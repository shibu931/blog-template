import "server-only";
import { gunzipSync, gzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { diffLines, diffWords } from "diff";
import { Types } from "mongoose";
import { deriveContent, documentToPlainText, type PostDocument } from "@/editor/document";
import { prepareDocument } from "@/editor/validate";
import { recordAudit } from "@/modules/audit";
import { findDuplicates, fingerprint } from "@/modules/moderation";
import { createPost, getPostForEditor, listPostsForComparison, updateImportProvenance } from "@/modules/posts";
import { can, type Actor } from "@/modules/rbac";
import { getSettings } from "@/modules/settings";
import { findOrCreateTagsByName } from "@/modules/tags";
import { withTransaction } from "@/server/db/transaction";
import { errors, isAppError, zodFieldErrors } from "@/server/errors";
import { storage } from "@/server/storage";
import { liveAdapter } from "./adapters/live";
import type { RetrievalOutcome, SourceAdapter } from "./adapters/types";
import { waybackAdapter } from "./adapters/wayback";
import { blocksToDocument, blocksToText } from "./extract/blocks";
import { isValidSelector } from "./extract/dom";
import { extractStory, type ExtractResult } from "./extract/pipeline";
import { ImportRecords, ImportSources } from "./model";
import {
  createDraftSchema,
  excerptFrom,
  isPublishableRights,
  RIGHTS_LABELS,
  setRightsSchema,
  type SetRightsResult,
  runImportSchema,
  type CreateDraftResult,
  sourceSchema,
  type DetectedSource,
  type DuplicateFinding,
  type ImportDTO,
  type ImportOptions,
  type ImportStatus,
  type RunImportInput,
  type SourceDTO,
  type SourceInput,
} from "./shared";
import { checkUrlShape, hostMatches, normalizeSourceUrl, parseWayback, URL_PROBLEM_MESSAGES } from "./url";

/**
 * Story Importer service. Every exported function checks `importer.manage` (Super Admin
 * only) itself, so no caller can skip it. Importing never creates or changes a post: the
 * result is an import record for review; a draft is created only by an explicit later step.
 */

const CACHE_MS = 24 * 3_600_000;

function guard(actor: Actor): void {
  if (!can(actor, "importer.manage")) throw errors.forbidden();
}

const oid = (id: string) => (Types.ObjectId.isValid(id) ? new Types.ObjectId(id) : null);
const sha256 = (s: string | Uint8Array) => createHash("sha256").update(s).digest("hex");
const rawKey = (id: string, name: "raw.html.gz" | "extracted.json") => `importer/${id}/${name}`;

// ---------- sources ----------

type SourceDoc = {
  _id: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
} & Omit<SourceDTO, "id" | "createdAt" | "updatedAt">;

const sourceToDTO = (d: SourceDoc): SourceDTO => ({
  id: d._id.toString(),
  name: d.name,
  domain: d.domain,
  allowLive: d.allowLive,
  contentSelectors: d.contentSelectors,
  removeSelectors: d.removeSelectors,
  titleSelector: d.titleSelector,
  authorSelector: d.authorSelector,
  dateSelector: d.dateSelector,
  categorySelector: d.categorySelector,
  tagSelector: d.tagSelector,
  rightsHolder: d.rightsHolder,
  permissionReference: d.permissionReference,
  permissionScope: d.permissionScope,
  notes: d.notes,
  createdAt: d.createdAt.toISOString(),
  updatedAt: d.updatedAt.toISOString(),
});

export async function listSources(actor: Actor): Promise<SourceDTO[]> {
  guard(actor);
  const docs = await ImportSources().find().sort({ name: 1 }).lean<SourceDoc[]>();
  return docs.map(sourceToDTO);
}

export async function saveSource(actor: Actor, input: SourceInput, id?: string): Promise<SourceDTO> {
  guard(actor);
  const parsed = sourceSchema.safeParse(input);
  if (!parsed.success)
    throw errors.validation(parsed.error.issues[0]?.message ?? "Invalid input.", zodFieldErrors(parsed.error));
  const data = parsed.data;
  const selectors = [
    ...data.contentSelectors,
    ...data.removeSelectors,
    data.titleSelector,
    data.authorSelector,
    data.dateSelector,
    data.categorySelector,
    data.tagSelector,
  ].filter(Boolean);
  const bad = selectors.find((s) => !isValidSelector(s));
  if (bad) {
    const message = `"${bad}" is not a valid CSS selector.`;
    throw errors.validation(message, { selectors: [message] });
  }
  if (id && !oid(id)) throw errors.notFound("Source not found.");

  return withTransaction(async (session) => {
    const clash = await ImportSources().findOne(
      { domain: data.domain, ...(id ? { _id: { $ne: id } } : {}) },
      { _id: 1 },
      { session },
    );
    if (clash) throw errors.conflict("A source for that domain already exists.");
    let doc: SourceDoc | null;
    if (id) {
      doc = await ImportSources()
        .findOneAndUpdate({ _id: id }, { $set: data }, { returnDocument: "after", session })
        .lean<SourceDoc>();
      if (!doc) throw errors.notFound("Source not found.");
    } else {
      const [created] = await ImportSources().create([{ ...data, createdBy: actor.userId }], { session });
      doc = created!.toObject() as SourceDoc;
    }
    await recordAudit(
      {
        actor,
        action: id ? "importer.source.update" : "importer.source.create",
        targetType: "importSource",
        targetId: doc._id.toString(),
        meta: { domain: data.domain, allowLive: data.allowLive },
      },
      session,
    );
    return sourceToDTO(doc);
  });
}

export async function deleteSource(actor: Actor, id: string): Promise<void> {
  guard(actor);
  if (!oid(id)) throw errors.notFound("Source not found.");
  await withTransaction(async (session) => {
    const doc = await ImportSources().findOneAndDelete({ _id: id }, { session }).lean<SourceDoc>();
    if (!doc) throw errors.notFound("Source not found.");
    await recordAudit(
      {
        actor,
        action: "importer.source.delete",
        targetType: "importSource",
        targetId: id,
        meta: { domain: doc.domain },
      },
      session,
    );
  });
}

async function sourceForHost(host: string): Promise<SourceDoc | null> {
  const all = await ImportSources().find().lean<SourceDoc[]>();
  // Most specific domain wins (blog.example.com over example.com).
  return all.filter((s) => hostMatches(host, s.domain)).sort((a, b) => b.domain.length - a.domain.length)[0] ?? null;
}

// ---------- detection ----------

/** Validates the address and says how it would be fetched. Throws a validation error with a readable reason. */
export async function detectSource(actor: Actor, url: string): Promise<DetectedSource> {
  guard(actor);
  return detect(url);
}

async function detect(url: string): Promise<DetectedSource> {
  const problem = checkUrlShape(url);
  if (problem) throw errors.validation(URL_PROBLEM_MESSAGES[problem], { url: [URL_PROBLEM_MESSAGES[problem]] });
  const wayback = parseWayback(url);
  if (wayback) {
    const host = new URL(wayback.originalUrl).hostname.toLowerCase();
    const src = await sourceForHost(host);
    return {
      kind: "wayback",
      fetchUrl: wayback.rawUrl,
      originalUrl: wayback.originalUrl,
      originalHost: host,
      snapshotTimestamp: wayback.timestamp,
      snapshotUrl: wayback.snapshotUrl,
      sourceId: src?._id.toString() ?? null,
      sourceName: src?.name ?? null,
    };
  }
  const parsed = new URL(url.trim());
  const host = parsed.hostname.toLowerCase();
  const src = await sourceForHost(host);
  if (!src || !src.allowLive) {
    const msg = src
      ? `Live fetching is not enabled for ${src.domain}. Use a Wayback Machine snapshot, or allow live fetching in the source profile if the owner authorized it.`
      : `${host} is not an authorized source. Use a Wayback Machine snapshot address, or add the site as a source profile with live fetching allowed.`;
    throw errors.validation(msg, { url: [msg] });
  }
  parsed.hash = "";
  return {
    kind: "live",
    fetchUrl: parsed.toString(),
    originalUrl: parsed.toString(),
    originalHost: host,
    snapshotTimestamp: null,
    snapshotUrl: null,
    sourceId: src._id.toString(),
    sourceName: src.name,
  };
}

// ---------- adapters (overridable in tests) ----------

let adapterFactory: (source: DetectedSource, profile: SourceDoc | null) => SourceAdapter = (source, profile) =>
  source.kind === "wayback" ? waybackAdapter() : liveAdapter(profile!.domain);

/** Tests only: replace network retrieval. */
export function setAdapterFactoryForTests(factory: typeof adapterFactory | null): void {
  adapterFactory =
    factory ?? ((source, profile) => (source.kind === "wayback" ? waybackAdapter() : liveAdapter(profile!.domain)));
}

// ---------- duplicates ----------

async function findImportDuplicates(
  selfId: Types.ObjectId,
  title: string,
  text: string,
  normalizedUrl: string | null,
): Promise<DuplicateFinding[]> {
  const findings: DuplicateFinding[] = [];
  const seen = new Set<string>();
  const push = (f: DuplicateFinding) => {
    const key = `${f.level}:${f.postId ?? ""}:${f.importId ?? ""}`;
    if (!seen.has(key)) {
      seen.add(key);
      findings.push(f);
    }
  };

  if (normalizedUrl) {
    const earlier = await ImportRecords()
      .find({ _id: { $ne: selfId }, normalizedUrl, status: { $in: ["extracted", "drafted"] } })
      .sort({ createdAt: -1 })
      .limit(5)
      .lean<{ _id: Types.ObjectId; postId: Types.ObjectId | null; metadata: { title?: string | null } | null }[]>();
    for (const e of earlier)
      push({
        level: "url",
        importId: e._id.toString(),
        postId: e.postId?.toString() ?? null,
        title: e.metadata?.title ?? "",
        similarity: 1,
      });
  }

  const textHash = sha256(text);
  const sameText = await ImportRecords()
    .find({ _id: { $ne: selfId }, textHash, status: { $in: ["extracted", "drafted"] } })
    .limit(5)
    .lean<{ _id: Types.ObjectId; postId: Types.ObjectId | null; metadata: { title?: string | null } | null }[]>();
  for (const e of sameText)
    push({
      level: "exact",
      importId: e._id.toString(),
      postId: e.postId?.toString() ?? null,
      title: e.metadata?.title ?? "",
      similarity: 1,
    });

  // Against every post in the CMS (drafts included), with the moderation fingerprints.
  const settings = await getSettings("moderation");
  const matches = await findDuplicates(
    new Types.ObjectId().toString(),
    title,
    text,
    fingerprint(title, text),
    settings,
  );
  const posts = new Map(
    (await listPostsForComparison([...new Set(matches.map((m) => m.subjectId))])).map((p) => [p.id, p]),
  );
  for (const m of matches) {
    const p = posts.get(m.subjectId);
    if (!p) continue;
    push({
      level: m.level,
      postId: p.id,
      importId: null,
      title: p.title,
      similarity: Math.round(m.similarity * 100) / 100,
    });
  }
  return findings.sort((a, b) => b.similarity - a.similarity).slice(0, 20);
}

// ---------- import ----------

type ImportDoc = {
  _id: Types.ObjectId;
  submittedUrl: string;
  normalizedUrl: string | null;
  source: (Omit<DetectedSource, "sourceId"> & { sourceId: Types.ObjectId | null }) | null;
  status: ImportStatus;
  finalUrl: string | null;
  httpStatus: number | null;
  pageKind: ImportDTO["pageKind"];
  method: ImportDTO["method"];
  confidence: number;
  metadata: ImportDTO["metadata"];
  stats: ImportDTO["stats"];
  warnings: ImportDTO["warnings"];
  duplicates: {
    level: DuplicateFinding["level"];
    postId: Types.ObjectId | null;
    importId: Types.ObjectId | null;
    title: string;
    similarity: number;
  }[];
  alternatives: ImportDTO["alternatives"];
  options: ImportOptions;
  error: string | null;
  errorCode: string | null;
  htmlHash: string | null;
  textHash: string | null;
  fetchedAt: Date | null;
  hasRaw: boolean;
  postId: Types.ObjectId | null;
  rights: {
    status: ImportDTO["rights"]["status"];
    holder: string;
    reference: string;
    scope: string;
    notes?: string;
    verifiedBy: Types.ObjectId | null;
    verifiedAt: Date | null;
  };
  attempts: number;
  importedBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
};

function toDTO(d: ImportDoc, fromCache = false): ImportDTO {
  return {
    id: d._id.toString(),
    status: d.status,
    submittedUrl: d.submittedUrl,
    source: d.source ? { ...d.source, sourceId: d.source.sourceId?.toString() ?? null } : null,
    finalUrl: d.finalUrl,
    httpStatus: d.httpStatus,
    pageKind: d.pageKind,
    method: d.method,
    confidence: d.confidence,
    metadata: d.metadata,
    stats: d.stats,
    warnings: d.warnings,
    duplicates: d.duplicates.map((x) => ({
      ...x,
      postId: x.postId?.toString() ?? null,
      importId: x.importId?.toString() ?? null,
    })),
    alternatives: d.alternatives,
    options: d.options,
    error: d.error,
    postId: d.postId?.toString() ?? null,
    rights: {
      status: d.rights.status,
      holder: d.rights.holder,
      reference: d.rights.reference,
      scope: d.rights.scope,
      notes: d.rights.notes ?? "",
      verifiedBy: d.rights.verifiedBy?.toString() ?? null,
      verifiedAt: d.rights.verifiedAt?.toISOString() ?? null,
    },
    fromCache,
    attempts: d.attempts,
    importedBy: d.importedBy.toString(),
    createdAt: d.createdAt.toISOString(),
    updatedAt: d.updatedAt.toISOString(),
  };
}

/** A recent, successful retrieval of exactly this snapshot/page, reused instead of fetching again. */
async function cachedHtml(fetchUrl: string): Promise<{ html: string; record: ImportDoc } | null> {
  const record = await ImportRecords()
    .findOne({
      "source.fetchUrl": fetchUrl,
      hasRaw: true,
      httpStatus: { $lt: 400 },
      fetchedAt: { $gte: new Date(Date.now() - CACHE_MS) },
    })
    .sort({ fetchedAt: -1 })
    .lean<ImportDoc>();
  if (!record) return null;
  const bytes = await storage().get(rawKey(record._id.toString(), "raw.html.gz"));
  if (!bytes) return null;
  return { html: gunzipSync(bytes).toString("utf8"), record };
}

/**
 * Fetches (or reuses a cached copy of) one explicitly submitted address, extracts the story
 * and records the result. Never follows links to other parts, never picks another snapshot,
 * never creates a post.
 */
export async function runImport(actor: Actor, raw: RunImportInput, retryOf?: string): Promise<ImportDTO> {
  guard(actor);
  const parsed = runImportSchema.safeParse(raw);
  if (!parsed.success)
    throw errors.validation(parsed.error.issues[0]?.message ?? "Invalid input.", zodFieldErrors(parsed.error));
  const input = parsed.data;
  const source = await detect(input.url);
  const profile = source.sourceId ? await ImportSources().findById(source.sourceId).lean<SourceDoc>() : null;
  const id = retryOf ? oid(retryOf) : new Types.ObjectId();
  if (!id) throw errors.notFound("Import not found.");
  const normalizedUrl = normalizeSourceUrl(source.originalUrl);

  let html: string | null = null;
  let retrieval: RetrievalOutcome | null = null;
  let fromCache = false;
  let fetchedAt = new Date();
  if (!input.refresh) {
    const cached = await cachedHtml(source.fetchUrl);
    if (cached) {
      html = cached.html;
      fromCache = true;
      fetchedAt = cached.record.fetchedAt ?? fetchedAt;
      retrieval = {
        ok: true,
        retrieval: {
          html,
          httpStatus: cached.record.httpStatus ?? 200,
          finalUrl: cached.record.finalUrl ?? source.fetchUrl,
          chain: [],
          bytes: html.length,
        },
      };
    }
  }
  if (!retrieval) retrieval = await adapterFactory(source, profile).retrieve(source);

  const base = {
    submittedUrl: input.url,
    normalizedUrl,
    source: { ...source, sourceId: profile?._id ?? null },
    options: input.options,
    importedBy: actor.userId,
    rights: {
      status: "unverified" as const,
      holder: profile?.rightsHolder ?? "",
      reference: profile?.permissionReference ?? "",
      scope: profile?.permissionScope ?? "",
      notes: "",
      verifiedBy: null,
      verifiedAt: null,
    },
  };

  if (!retrieval.ok) {
    const p = retrieval.problem;
    const status: ImportStatus = p.alternatives.length > 0 ? "needs_choice" : "failed";
    const doc = await persist(id, !!retryOf, {
      ...base,
      status,
      pageKind: p.pageKind ?? null,
      error: p.message,
      errorCode: p.code,
      alternatives: p.alternatives,
      hasRaw: false,
    });
    await recordAudit({
      actor,
      action: "importer.run",
      targetType: "importRecord",
      targetId: id.toString(),
      meta: { status, code: p.code, host: source.originalHost },
    });
    return toDTO(doc);
  }

  const r = retrieval.retrieval;
  html = r.html;
  const extracted = extractStory({
    html,
    httpStatus: r.httpStatus,
    originalUrl: source.originalUrl,
    mode: input.options.mode,
    profile: profile ?? undefined,
    extractMetadata: input.options.extractMetadata,
    detectMultipart: input.options.detectMultipart,
    integrityChecks: input.options.integrityChecks,
  });

  const htmlBytes = Buffer.from(html, "utf8");
  // Each record keeps its own copy, so purging one import's raw data never affects another.
  await storage().put(rawKey(id.toString(), "raw.html.gz"), gzipSync(htmlBytes), { contentType: "application/gzip" });

  const common = {
    ...base,
    finalUrl: r.finalUrl,
    chain: r.chain,
    httpStatus: r.httpStatus,
    pageKind: extracted.pageKind,
    method: extracted.method,
    confidence: extracted.confidence,
    metadata: extracted.metadata,
    warnings: extracted.warnings,
    htmlHash: sha256(htmlBytes),
    fetchedAt,
    hasRaw: true,
    alternatives: [],
  };

  const failure = failureOf(extracted);
  if (failure) {
    const doc = await persist(id, !!retryOf, {
      ...common,
      status: "failed",
      error: failure.message,
      errorCode: failure.code,
      stats: { words: 0, paragraphs: 0, readingTimeMin: 0 },
    });
    await recordAudit({
      actor,
      action: "importer.run",
      targetType: "importRecord",
      targetId: id.toString(),
      meta: { status: "failed", code: failure.code, host: source.originalHost },
    });
    return toDTO(doc, fromCache);
  }

  let doc: PostDocument;
  try {
    doc = prepareDocument(blocksToDocument(extracted.blocks), { canHtmlBlock: false });
  } catch (err) {
    if (!isAppError(err)) throw err;
    const saved = await persist(id, !!retryOf, {
      ...common,
      status: "failed",
      error: "The extracted text could not be converted into an editor document (too long or malformed).",
      errorCode: "document_invalid",
      stats: extracted.stats,
    });
    await recordAudit({
      actor,
      action: "importer.run",
      targetType: "importRecord",
      targetId: id.toString(),
      meta: { status: "failed", code: "document_invalid", host: source.originalHost },
    });
    return toDTO(saved, fromCache);
  }
  const derived = deriveContent(doc);
  const rawText = blocksToText(extracted.blocks);
  const title = extracted.metadata.title ?? "";
  const duplicates = input.options.detectDuplicates
    ? await findImportDuplicates(id, title, derived.text, normalizedUrl)
    : [];

  // The raw extraction is written once and never modified; editing happens on the draft post.
  await storage().put(
    rawKey(id.toString(), "extracted.json"),
    Buffer.from(JSON.stringify({ doc, text: rawText }), "utf8"),
    { contentType: "application/json" },
  );

  const saved = await persist(id, !!retryOf, {
    ...common,
    status: "extracted",
    error: null,
    errorCode: null,
    textHash: sha256(derived.text),
    stats: { words: derived.wordCount, paragraphs: extracted.stats.paragraphs, readingTimeMin: derived.readingTimeMin },
    duplicates: duplicates.map((d) => ({
      ...d,
      postId: d.postId ? new Types.ObjectId(d.postId) : null,
      importId: d.importId ? new Types.ObjectId(d.importId) : null,
    })),
  });
  await recordAudit({
    actor,
    action: "importer.run",
    targetType: "importRecord",
    targetId: id.toString(),
    meta: {
      status: "extracted",
      method: extracted.method,
      words: derived.wordCount,
      duplicates: duplicates.length,
      host: source.originalHost,
      cached: fromCache,
    },
  });
  return toDTO(saved, fromCache);
}

function failureOf(x: ExtractResult): { code: string; message: string } | null {
  if (x.pageKind && x.pageKind !== "story") {
    const extra = x.redirectTo ? ` It points to ${x.redirectTo}; import that address if it is the story.` : "";
    return { code: `page_${x.pageKind}`, message: `${x.pageReason}${extra}` };
  }
  if (x.blocks.length === 0)
    return {
      code: "nothing_found",
      message: x.warnings.find((w) => w.code === "nothing_found")?.message ?? "No story text was found.",
    };
  return null;
}

async function persist(id: Types.ObjectId, isRetry: boolean, values: Record<string, unknown>): Promise<ImportDoc> {
  const reset = {
    duplicates: [],
    warnings: [],
    alternatives: [],
    metadata: null,
    method: null,
    confidence: 0,
    textHash: null,
    error: null,
    errorCode: null,
    chain: [],
    finalUrl: null,
    httpStatus: null,
  };
  if (isRetry) {
    const existing = await ImportRecords()
      .findById(id, { postId: 1, rights: 1, status: 1 })
      .lean<Pick<ImportDoc, "postId" | "rights" | "status">>();
    if (!existing) throw errors.notFound("Import not found.");
    // A retry never detaches an existing draft or resets verified rights.
    const { rights: _rights, ...rest } = values;
    void _rights;
    const status = existing.postId && values.status === "extracted" ? "drafted" : values.status;
    const doc = await ImportRecords()
      .findOneAndUpdate(
        { _id: id },
        { $set: { ...reset, ...rest, status }, $inc: { attempts: 1 } },
        { returnDocument: "after" },
      )
      .lean<ImportDoc>();
    return doc!;
  }
  const [created] = await ImportRecords().create([{ _id: id, ...reset, ...values }]);
  return created!.toObject() as ImportDoc;
}

export async function retryImport(actor: Actor, id: string): Promise<ImportDTO> {
  guard(actor);
  const record = oid(id) ? await ImportRecords().findById(id).lean<ImportDoc>() : null;
  if (!record) throw errors.notFound("Import not found.");
  // Once a draft exists, its raw extraction is the reference for comparison: never overwrite it.
  // Re-extracting then creates a new history entry instead.
  return runImport(
    actor,
    { url: record.submittedUrl, options: record.options, refresh: true },
    record.postId ? undefined : id,
  );
}

// ---------- reads ----------

export async function getImport(actor: Actor, id: string): Promise<ImportDTO> {
  guard(actor);
  const record = oid(id) ? await ImportRecords().findById(id).lean<ImportDoc>() : null;
  if (!record) throw errors.notFound("Import not found.");
  return toDTO(record);
}

/** The immutable raw extraction (document and plain text) of an import. */
export async function getRawExtraction(actor: Actor, id: string): Promise<{ doc: PostDocument; text: string } | null> {
  guard(actor);
  if (!oid(id)) throw errors.notFound("Import not found.");
  const bytes = await storage().get(rawKey(id, "extracted.json"));
  return bytes ? (JSON.parse(Buffer.from(bytes).toString("utf8")) as { doc: PostDocument; text: string }) : null;
}

export interface ImportListQuery {
  status?: ImportStatus;
  page?: number;
  pageSize?: number;
}

export async function listImports(
  actor: Actor,
  query: ImportListQuery = {},
): Promise<{ items: ImportDTO[]; total: number; page: number; pageSize: number }> {
  guard(actor);
  const pageSize = Math.min(Math.max(query.pageSize ?? 25, 1), 100);
  const page = Math.max(query.page ?? 1, 1);
  const filter = query.status ? { status: query.status } : {};
  const [rows, total] = await Promise.all([
    ImportRecords()
      .find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * pageSize)
      .limit(pageSize)
      .lean<ImportDoc[]>(),
    ImportRecords().countDocuments(filter),
  ]);
  return { items: rows.map((r) => toDTO(r)), total, page, pageSize };
}

// ---------- drafts ----------

const DRAFT_LOCK_MS = 5 * 60_000;

/**
 * Creates a draft post from an import, through the normal post service (its validation,
 * revisions and audit). The story text is the raw extraction, unchanged. The draft is never
 * published here: publishing goes through the usual workflow.
 */
export async function createDraftFromImport(actor: Actor, raw: unknown): Promise<CreateDraftResult> {
  guard(actor);
  if (!can(actor, "post.create")) throw errors.forbidden();
  const parsed = createDraftSchema.safeParse(raw);
  if (!parsed.success) throw errors.validation("Check the highlighted fields.", zodFieldErrors(parsed.error));
  const input = parsed.data;
  const id = oid(input.id);
  const record = id ? await ImportRecords().findById(id).lean<ImportDoc>() : null;
  if (!record) throw errors.notFound("Import not found.");
  if (record.postId) throw errors.conflict("A draft was already created from this import.");
  if (record.status !== "extracted")
    throw errors.conflict("Only an import that is ready for review can become a draft.");
  const extraction = await getRawExtraction(actor, input.id);
  if (!extraction) throw errors.conflict("The extracted text of this import is missing. Retry the import.");

  // Claim the record so a double submit cannot create two drafts.
  const now = new Date();
  const claimed = await ImportRecords().findOneAndUpdate(
    {
      _id: id,
      postId: null,
      status: "extracted",
      $or: [{ draftingAt: null }, { draftingAt: { $lt: new Date(now.getTime() - DRAFT_LOCK_MS) } }],
    },
    { $set: { draftingAt: now } },
  );
  if (!claimed) throw errors.conflict("A draft is already being created from this import.");

  try {
    const tags = await findOrCreateTagsByName(actor, input.tags);
    const originalUrl = record.source?.originalUrl ?? "";
    const post = await createPost(
      actor,
      {
        title: input.title,
        excerpt: excerptFrom(record.metadata?.description),
        doc: extraction.doc,
        categoryId: input.categoryId,
        tagIds: tags.ids,
        source: {
          type: "imported",
          url: /^https?:\/\//i.test(originalUrl) && originalUrl.length <= 2048 ? originalUrl : "",
          attribution: input.attribution,
        },
        series: input.series,
      },
      {
        provenance: {
          importId: input.id,
          rightsStatus: record.rights.status,
          publishable: isPublishableRights(record.rights.status),
        },
      },
    );
    await ImportRecords().updateOne(
      { _id: id },
      { $set: { postId: new Types.ObjectId(post.id), status: "drafted", draftingAt: null } },
    );
    await recordAudit({
      actor,
      action: "importer.draft",
      targetType: "importRecord",
      targetId: input.id,
      meta: { postId: post.id, status: "drafted", createdTags: tags.created },
    });
    return { postId: post.id, createdTags: tags.created, skippedTags: tags.skipped };
  } catch (err) {
    await ImportRecords().updateOne({ _id: id, draftingAt: now }, { $set: { draftingAt: null } });
    throw err;
  }
}

export interface ImportComparison {
  postId: string;
  postTitle: string;
  postStatus: string;
  rawWords: number;
  draftWords: number;
  /** Word-level diff; paragraph-level when the texts are too different to diff by word quickly; null if even that is too slow. */
  granularity: "word" | "paragraph" | null;
  parts: { value: string; kind: "added" | "removed" | "same" }[];
  addedWords: number;
  removedWords: number;
}

const wordsIn = (s: string) => s.split(/\s+/).filter(Boolean).length;

/** The raw extraction against the draft's current working copy. Null when there is no draft (any more). */
export async function compareImportWithDraft(actor: Actor, id: string): Promise<ImportComparison | null> {
  guard(actor);
  const record = oid(id) ? await ImportRecords().findById(id, { postId: 1 }).lean<Pick<ImportDoc, "postId">>() : null;
  if (!record) throw errors.notFound("Import not found.");
  if (!record.postId) return null;
  const extraction = await getRawExtraction(actor, id);
  if (!extraction) return null;
  let post;
  try {
    post = await getPostForEditor(actor, record.postId.toString());
  } catch (err) {
    if (isAppError(err) && err.code === "NOT_FOUND") return null;
    throw err;
  }
  // The same conversion on both sides, so only real edits show.
  const before = documentToPlainText(extraction.doc);
  const after = documentToPlainText(post.doc);
  let granularity: ImportComparison["granularity"] = "word";
  let changes = diffWords(before, after, { timeout: 3000 });
  if (!changes) {
    granularity = "paragraph";
    changes = diffLines(before, after, { timeout: 3000 });
  }
  const parts = (changes ?? []).map((c) => ({
    value: c.value,
    kind: (c.added ? "added" : c.removed ? "removed" : "same") as "added" | "removed" | "same",
  }));
  if (!changes) granularity = null;
  return {
    postId: post.id,
    postTitle: post.title,
    postStatus: post.status,
    rawWords: wordsIn(before),
    draftWords: wordsIn(after),
    granularity,
    parts,
    addedWords: parts.filter((p) => p.kind === "added").reduce((n, p) => n + wordsIn(p.value), 0),
    removedWords: parts.filter((p) => p.kind === "removed").reduce((n, p) => n + wordsIn(p.value), 0),
  };
}

// ---------- rights ----------

/**
 * Records the rights decision for an import (Super Admin only), audited with before and
 * after. A draft made from it follows: publishing is allowed only for verified statuses.
 */
export async function setImportRights(actor: Actor, raw: unknown): Promise<SetRightsResult> {
  guard(actor);
  const parsed = setRightsSchema.safeParse(raw);
  if (!parsed.success) throw errors.validation("Check the highlighted fields.", zodFieldErrors(parsed.error));
  const input = parsed.data;
  const id = oid(input.id);
  const record = id ? await ImportRecords().findById(id).lean<ImportDoc>() : null;
  if (!record) throw errors.notFound("Import not found.");

  const publishable = isPublishableRights(input.status);
  const before = record.rights;
  const unchanged =
    before.status === input.status &&
    before.holder === input.holder &&
    before.reference === input.reference &&
    before.scope === input.scope &&
    (before.notes ?? "") === input.notes;
  if (unchanged) return { item: toDTO(record), unscheduled: false, livePublic: false };

  // Whoever confirms a verified status (or changes its evidence) is recorded as verifying it.
  const verified = publishable
    ? { verifiedBy: new Types.ObjectId(actor.userId), verifiedAt: new Date() }
    : { verifiedBy: null, verifiedAt: null };
  return withTransaction(async (session) => {
    const updated = await ImportRecords()
      .findOneAndUpdate(
        { _id: id },
        {
          $set: {
            rights: {
              status: input.status,
              holder: input.holder,
              reference: input.reference,
              scope: input.scope,
              notes: input.notes,
              ...verified,
            },
          },
        },
        { returnDocument: "after", session },
      )
      .lean<ImportDoc>();

    let outcome = { unscheduled: false, livePublic: false };
    if (record.postId) {
      outcome = await updateImportProvenance(
        actor,
        record.postId.toString(),
        {
          importId: input.id,
          rightsStatus: input.status,
          publishable,
        },
        session,
      );
    }
    const changes: Record<string, [unknown, unknown]> = {};
    for (const k of ["status", "holder", "reference", "scope", "notes"] as const) {
      const a = k === "notes" ? (before.notes ?? "") : before[k];
      if (a !== input[k]) changes[k] = [a, input[k]];
    }
    await recordAudit(
      {
        actor,
        action: "importer.rights",
        targetType: "importRecord",
        targetId: input.id,
        changes,
        meta: {
          status: RIGHTS_LABELS[input.status],
          postId: record.postId?.toString() ?? null,
          unscheduled: outcome.unscheduled,
          livePublic: outcome.livePublic,
        },
      },
      session,
    );
    return { item: toDTO(updated!), ...outcome };
  });
}
