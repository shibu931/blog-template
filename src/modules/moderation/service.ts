import "server-only";
import { Types } from "mongoose";
import { recordAudit } from "@/modules/audit";
import { Authors } from "@/modules/authors";
import { notifyUser } from "@/modules/notifications";
import {
  getAuthorRecentActivity,
  getPostForAnalysis,
  listExistingPostIds,
  getPublicPostRefs,
  listPostsForComparison,
  listRecentPostTitles,
  type PostForAnalysis,
} from "@/modules/posts";
import { can, type Actor } from "@/modules/rbac";
import { getSettings, type SettingsValue } from "@/modules/settings";
import { getDisplayNames, Users } from "@/modules/users";
import { withTransaction } from "@/server/db/transaction";
import { errors } from "@/server/errors";
import { logger } from "@/server/log/logger";
import { analyze, ANALYZER_VERSION, type Analysis } from "./analyzer";
import type { DetectorInput, DuplicateMatch, Signal } from "./detectors";
import { ContentFingerprints, ContentParagraphs, ModerationActions, ModerationReports, SpamDetections } from "./model";
import {
  createReportSchema,
  listQueueSchema,
  resolveItemSchema,
  type QueueCounts,
  type QueueItemDTO,
  type QueueKey,
  type ReportStatus,
  type SubjectType,
  type SuspiciousAccountDTO,
} from "./shared";
import { fingerprint, jaccard, normalizeText, shingles, trigrams, words, type Fingerprint } from "./text";

type ModerationSettings = SettingsValue<"moderation">;

const oid = (id: string) => new Types.ObjectId(id);
const OPEN_STATUSES: ReportStatus[] = ["open", "in_review", "escalated"];
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** A paragraph that appears in more than this many posts is boilerplate, not copying. */
export const BOILERPLATE_POSTS = 5;
const MAX_NEAR_CANDIDATES = 10;

// ---------------------------------------------------------------------------------------
// Duplicate detection
// ---------------------------------------------------------------------------------------

export async function findDuplicates(
  postId: string,
  title: string,
  text: string,
  fp: Fingerprint,
  settings: ModerationSettings,
): Promise<DuplicateMatch[]> {
  const self = oid(postId);
  const matches: DuplicateMatch[] = [];
  const seen = new Set<string>();
  const add = (m: DuplicateMatch) => {
    matches.push(m);
    seen.add(`${m.level}:${m.subjectId}`);
  };

  const exact = await ContentFingerprints()
    .find({ exactHash: fp.exactHash, postId: { $ne: self } })
    .limit(5)
    .lean<{ postId: Types.ObjectId }[]>();
  for (const e of exact) add({ level: "exact", similarity: 1, subjectId: e.postId.toString() });

  const norm = await ContentFingerprints()
    .find({ normHash: fp.normHash, postId: { $ne: self } })
    .limit(5)
    .lean<{ postId: Types.ObjectId }[]>();
  for (const n of norm) {
    if (!seen.has(`exact:${n.postId.toString()}`))
      add({ level: "normalized", similarity: 1, subjectId: n.postId.toString() });
  }

  // Near duplicates: LSH candidates (shared bands), verified with exact Jaccard on 5-word shingles.
  if (fp.minhashBands.length > 0) {
    const candidates = await ContentFingerprints()
      .find({ minhashBands: { $in: fp.minhashBands }, postId: { $ne: self } }, { postId: 1, minhashBands: 1 })
      .limit(100)
      .lean<{ postId: Types.ObjectId; minhashBands: string[] }[]>();
    const mine = new Set(fp.minhashBands);
    const ranked = candidates
      .map((c) => ({ id: c.postId.toString(), shared: c.minhashBands.filter((b) => mine.has(b)).length }))
      .filter((c) => !seen.has(`exact:${c.id}`) && !seen.has(`normalized:${c.id}`))
      .sort((a, b) => b.shared - a.shared)
      .slice(0, MAX_NEAR_CANDIDATES);
    if (ranked.length > 0) {
      const mineShingles = shingles(words(normalizeText(text)));
      const others = await listPostsForComparison(ranked.map((r) => r.id));
      for (const o of others) {
        const sim = jaccard(mineShingles, shingles(words(normalizeText(o.text))));
        if (sim >= settings.duplicateSimilarity) add({ level: "near", similarity: sim, subjectId: o.id });
      }
    }
  }

  // Titles: identical after normalisation, or very close by character trigrams.
  const titleNorm = normalizeText(title);
  if (titleNorm.length > 0) {
    const sameTitle = await ContentFingerprints()
      .find({ titleNormHash: fp.titleNormHash, postId: { $ne: self } })
      .limit(5)
      .lean<{ postId: Types.ObjectId }[]>();
    for (const t of sameTitle) add({ level: "title", similarity: 1, subjectId: t.postId.toString() });
    if (sameTitle.length === 0 && titleNorm.length >= 12) {
      const mineTri = trigrams(titleNorm);
      for (const other of await listRecentPostTitles(postId)) {
        const sim = jaccard(mineTri, trigrams(normalizeText(other.title)));
        if (sim >= 0.85) {
          add({ level: "title", similarity: sim, subjectId: other.id });
          break;
        }
      }
    }
  }

  // Paragraphs copied word for word (long paragraphs only; widely repeated ones are boilerplate).
  if (fp.paragraphs.length > 0) {
    const hashes = fp.paragraphs.map((p) => p.hash);
    const rows = await ContentParagraphs()
      .find({ hash: { $in: hashes }, postId: { $ne: self } }, { hash: 1, postId: 1 })
      .limit(500)
      .lean<{ hash: string; postId: Types.ObjectId }[]>();
    const byHash = new Map<string, Set<string>>();
    for (const r of rows) {
      const set = byHash.get(r.hash) ?? new Set<string>();
      set.add(r.postId.toString());
      byHash.set(r.hash, set);
    }
    for (const [, owners] of byHash) {
      if (owners.size > BOILERPLATE_POSTS) continue;
      add({ level: "paragraph", similarity: 1, subjectId: [...owners][0]! });
    }
  }
  // Posts in the trash no longer count as originals.
  const alive = await listExistingPostIds([...new Set(matches.map((m) => m.subjectId))]);
  return matches.filter((m) => alive.has(m.subjectId));
}

async function storeFingerprint(postId: string, fp: Fingerprint): Promise<void> {
  const id = oid(postId);
  await ContentFingerprints().updateOne(
    { postId: id },
    {
      $set: {
        exactHash: fp.exactHash,
        normHash: fp.normHash,
        titleNormHash: fp.titleNormHash,
        minhashBands: fp.minhashBands,
        shingleCount: fp.shingleCount,
      },
    },
    { upsert: true },
  );
  await ContentParagraphs().deleteMany({ postId: id });
  if (fp.paragraphs.length > 0) {
    await ContentParagraphs().insertMany(fp.paragraphs.map((p) => ({ postId: id, hash: p.hash, idx: p.idx })));
  }
}

/** Remove a post from the duplicate index (deleted posts must not match new content). */
export async function removeFingerprint(postId: string): Promise<void> {
  await ContentFingerprints().deleteOne({ postId: oid(postId) });
  await ContentParagraphs().deleteMany({ postId: oid(postId) });
}

// ---------------------------------------------------------------------------------------
// Posts
// ---------------------------------------------------------------------------------------

function detectorInput(
  kind: "post" | "comment",
  base: Pick<DetectorInput, "title" | "text" | "excerpt" | "seoTitle" | "seoDescription" | "links">,
  settings: ModerationSettings,
  context: DetectorInput["context"],
): DetectorInput {
  return {
    kind,
    ...base,
    blockedPhrases: settings.blockedPhrases,
    thinWords: settings.thinContentWords,
    context,
  };
}

const sumOf = (signals: Signal[], pick: (s: Signal) => boolean) =>
  Math.round(signals.filter(pick).reduce((n, s) => n + s.weight * s.severity, 0));

async function authorContext(authorId: string): Promise<{ userId: string | null; context: DetectorInput["context"] }> {
  const author = await Authors().findById(authorId).select("userId").lean<{ userId: Types.ObjectId }>();
  const empty = { recentSubmissions: 0, recentRejected: 0, accountAgeDays: null, duplicates: [] };
  if (!author) return { userId: null, context: empty };
  const [user, activity] = await Promise.all([
    Users().findById(author.userId).select("createdAt").lean<{ createdAt: Date }>(),
    getAuthorRecentActivity(authorId),
  ]);
  return {
    userId: author.userId.toString(),
    context: {
      ...empty,
      recentSubmissions: activity.createdLastHour,
      recentRejected: activity.rejectedLast30Days,
      accountAgeDays: user ? (Date.now() - user.createdAt.getTime()) / DAY : null,
    },
  };
}

export interface PostAnalysisResult extends Analysis {
  detectionId: string;
  matches: DuplicateMatch[];
}

/**
 * Analyse a post: fingerprint it, look for duplicates, run the detectors, store the result
 * and raise (or clear) review items. Never changes the post: moderators decide.
 * Idempotent: running it twice on unchanged content stores one detection.
 */
export async function analyzePost(postId: string): Promise<PostAnalysisResult | null> {
  const settings = await getSettings("moderation");
  const post = await getPostForAnalysis(postId);
  if (!post || !settings.enabled) return null;

  const fp = fingerprint(post.title, post.text);
  const duplicates = await findDuplicates(post.id, post.title, post.text, fp, settings);
  await storeFingerprint(post.id, fp);

  const { userId, context } = await authorContext(post.authorId);
  const input = detectorInput(
    "post",
    {
      title: post.title,
      text: post.text,
      excerpt: post.excerpt,
      seoTitle: post.seoTitle,
      seoDescription: post.seoDescription,
      links: post.links,
    },
    settings,
    { ...context, duplicates },
  );
  const thresholds = { medium: settings.mediumThreshold, high: settings.highThreshold };
  const result = analyze(input, thresholds);

  const version = post.updatedAt.getTime();
  const existing = await SpamDetections()
    .findOne({
      subjectType: "post",
      subjectId: oid(post.id),
      subjectVersion: version,
      analyzerVersion: ANALYZER_VERSION,
    })
    .select("_id")
    .lean<{ _id: Types.ObjectId }>();
  const detection =
    existing ??
    (await SpamDetections().create({
      subjectType: "post",
      subjectId: oid(post.id),
      subjectVersion: version,
      analyzerVersion: ANALYZER_VERSION,
      score: result.score,
      band: result.band,
      signals: result.signals.map((s) => ({ ...s, evidence: s.evidence ?? "" })),
      matches: duplicates.map((d) => ({ subjectId: oid(d.subjectId), level: d.level, similarity: d.similarity })),
    }));
  const detectionId = detection._id.toString();

  await reconcileItems(post, userId, result, detectionId, thresholds);
  return { ...result, detectionId, matches: duplicates };
}

const REAL_DUP_CODES = new Set(["dup.exact", "dup.normalized", "dup.nearMinHash", "dup.paragraph"]);

async function reconcileItems(
  post: PostForAnalysis,
  ownerUserId: string | null,
  result: Analysis,
  detectionId: string,
  thresholds: { medium: number; high: number },
): Promise<void> {
  const dupScore = sumOf(result.signals, (s) => REAL_DUP_CODES.has(s.code));
  const otherScore = sumOf(result.signals, (s) => s.group !== "dup");
  const wanted: { queue: QueueKey; score: number; reason: "duplicate" | "auto" }[] = [];
  if (dupScore >= thresholds.medium) wanted.push({ queue: "duplicates", score: dupScore, reason: "duplicate" });
  if (otherScore >= thresholds.medium) wanted.push({ queue: "spam", score: otherScore, reason: "auto" });

  // A moderator who called this a false positive is not asked again until the content changes.
  const dismissed = await ModerationActions()
    .findOne({
      subjectType: "post",
      subjectId: oid(post.id),
      action: "false_positive",
      createdAt: { $gte: post.updatedAt },
    })
    .select("_id")
    .lean();

  const kept: string[] = [];
  for (const w of wanted) {
    if (dismissed) continue;
    kept.push(w.queue);
    const created = await raiseItem({
      subjectType: "post",
      subjectId: post.id,
      queue: w.queue,
      reason: w.reason,
      score: w.score,
      band: w.score >= thresholds.high ? "high" : "medium",
      detectionId,
    });
    if (created && w.queue === "duplicates" && ownerUserId) {
      // Authors learn that a similar article exists, never which one (private drafts stay private).
      await notifyUser(ownerUserId, {
        type: "post.similar",
        title: `“${post.title}” looks very similar to an existing article.`,
        body: "A moderator will take a look. You can keep editing meanwhile.",
        link: `/admin/posts/${post.id}`,
      }).catch((err: unknown) => logger.warn({ err }, "similar-article notification failed"));
    }
  }
  await ModerationReports().updateMany(
    {
      subjectType: "post",
      subjectId: oid(post.id),
      source: "system",
      status: { $in: OPEN_STATUSES },
      queue: { $nin: kept },
    },
    {
      $set: {
        status: "dismissed",
        resolution: "Cleared by re-analysis: the content no longer matches.",
        resolvedAt: new Date(),
      },
    },
  );
}

/** Create or refresh the open system item for a subject/queue. Returns true when newly created. */
async function raiseItem(args: {
  subjectType: SubjectType;
  subjectId: string;
  queue: QueueKey;
  reason: "duplicate" | "auto";
  score: number;
  band: "medium" | "high";
  detectionId: string;
}): Promise<boolean> {
  const filter = {
    subjectType: args.subjectType,
    subjectId: oid(args.subjectId),
    source: "system" as const,
    queue: args.queue,
    status: { $in: OPEN_STATUSES },
  };
  const update = {
    $set: {
      score: args.score,
      band: args.band,
      priority: args.band === "high" ? "high" : "normal",
      detectionId: oid(args.detectionId),
      reason: args.reason,
    },
    $setOnInsert: { status: "open", details: "" },
  };
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = (await ModerationReports().findOneAndUpdate(filter, update, {
        upsert: true,
        includeResultMetadata: true,
      })) as unknown as { lastErrorObject?: { upserted?: unknown } };
      return !!res.lastErrorObject?.upserted;
    } catch (err) {
      if ((err as { code?: number }).code !== 11000) throw err;
    }
  }
  return false;
}

// ---------------------------------------------------------------------------------------
// Comments (synchronous, cheap)
// ---------------------------------------------------------------------------------------

export interface CommentScreen {
  hold: boolean;
  band: "low" | "medium" | "high";
  score: number;
  reason: string;
  signals: Signal[];
}

/**
 * Screen a comment before it goes live. The caller supplies cheap counts from its own data;
 * nothing is rejected: a high-risk comment is held for a moderator with the reasons attached.
 */
export async function screenComment(
  body: string,
  context: {
    recentSubmissions: number;
    recentRejected: number;
    accountAgeDays: number | null;
    sameTextElsewhere: number;
  },
): Promise<CommentScreen> {
  const settings = await getSettings("moderation");
  const clean: CommentScreen = { hold: false, band: "low", score: 0, reason: "", signals: [] };
  if (!settings.enabled) return clean;
  const duplicates: DuplicateMatch[] =
    context.sameTextElsewhere >= 2 ? [{ level: "exact", similarity: 1, subjectId: "000000000000000000000000" }] : [];
  const input = detectorInput(
    "comment",
    { title: "", text: body, excerpt: "", seoTitle: "", seoDescription: "", links: [] },
    settings,
    {
      recentSubmissions: context.recentSubmissions,
      recentRejected: context.recentRejected,
      accountAgeDays: context.accountAgeDays,
      duplicates,
    },
  );
  const result = analyze(input, { medium: settings.mediumThreshold, high: settings.highThreshold });
  const top = result.signals[0];
  return {
    hold: result.band === "high",
    band: result.band,
    score: result.score,
    reason: top ? `Flagged for review: ${top.explanation}` : "",
    signals: result.signals,
  };
}

/** Record a comment's detection and open a queue item for it (called after the comment exists). */
export async function recordCommentScreen(commentId: string, screen: CommentScreen): Promise<void> {
  if (screen.band === "low") return;
  const settings = await getSettings("moderation");
  const detection = await SpamDetections().create({
    subjectType: "comment",
    subjectId: oid(commentId),
    subjectVersion: 0,
    analyzerVersion: ANALYZER_VERSION,
    score: screen.score,
    band: screen.band,
    signals: screen.signals.map((s) => ({ ...s, evidence: s.evidence ?? "" })),
  });
  await raiseItem({
    subjectType: "comment",
    subjectId: commentId,
    queue: "spam",
    reason: "auto",
    score: screen.score,
    band: screen.score >= settings.highThreshold ? "high" : "medium",
    detectionId: detection._id.toString(),
  });
}

// ---------------------------------------------------------------------------------------
// Reports by readers
// ---------------------------------------------------------------------------------------

export async function createReport(actor: Actor, input: unknown): Promise<{ created: boolean }> {
  const data = createReportSchema.parse(input);
  if (!can(actor, "report.create")) throw errors.forbidden();
  const { Comments } = await import("@/modules/comments");

  if (data.subjectType === "post") {
    const post = (await getPublicPostRefs([data.subjectId])).get(data.subjectId);
    if (!post) throw errors.notFound("That article isn't available.");
    if (post.ownerUserId === actor.userId) throw errors.unprocessable("You can't report your own content.");
  } else {
    const c = await Comments()
      .findOne({ _id: data.subjectId, status: "published", deletedAt: null })
      .select("authorUserId")
      .lean<{ authorUserId: Types.ObjectId }>();
    if (!c) throw errors.notFound("That comment isn't available.");
    if (c.authorUserId.toString() === actor.userId) throw errors.unprocessable("You can't report your own content.");
  }

  try {
    await ModerationReports().create({
      subjectType: data.subjectType,
      subjectId: oid(data.subjectId),
      source: "user",
      reporterUserId: oid(actor.userId),
      reason: data.reason,
      details: data.details,
      queue: "reports",
      status: "open",
      priority: "normal",
    });
  } catch (err) {
    if ((err as { code?: number }).code === 11000) return { created: false };
    throw err;
  }
  // Several independent reports make the item urgent.
  const open = await ModerationReports().countDocuments({
    subjectType: data.subjectType,
    subjectId: oid(data.subjectId),
    source: "user",
    status: { $in: OPEN_STATUSES },
  });
  if (open >= 3) {
    await ModerationReports().updateMany(
      { subjectType: data.subjectType, subjectId: oid(data.subjectId), source: "user", status: { $in: OPEN_STATUSES } },
      { $set: { priority: "high" } },
    );
  }
  return { created: true };
}

// ---------------------------------------------------------------------------------------
// Queues
// ---------------------------------------------------------------------------------------

function requireQueueAccess(actor: Actor): void {
  if (!can(actor, "moderation.queue")) throw errors.forbidden();
}

type ReportDoc = {
  _id: Types.ObjectId;
  subjectType: SubjectType;
  subjectId: Types.ObjectId;
  source: "user" | "system";
  reporterUserId: Types.ObjectId | null;
  reason: QueueItemDTO["reason"];
  details: string;
  detectionId: Types.ObjectId | null;
  band: "low" | "medium" | "high" | null;
  score: number;
  queue: QueueKey;
  status: QueueItemDTO["status"];
  priority: "low" | "normal" | "high";
  resolution: string;
  createdAt: Date;
};

export async function countQueues(actor: Actor): Promise<QueueCounts> {
  requireQueueAccess(actor);
  const rows = await ModerationReports().aggregate<{ _id: QueueKey; n: number }>([
    { $match: { status: { $in: OPEN_STATUSES }, queue: { $ne: "accounts" } } },
    { $group: { _id: "$queue", n: { $sum: 1 } } },
  ]);
  const counts: QueueCounts = { duplicates: 0, spam: 0, reports: 0, accounts: 0 };
  for (const r of rows) counts[r._id] = r.n;
  counts.accounts = (await findSuspiciousAccounts(100)).length;
  return counts;
}

export async function listQueue(
  actor: Actor,
  input: unknown,
): Promise<{ items: QueueItemDTO[]; nextCursor: string | null }> {
  requireQueueAccess(actor);
  const { queue, status, cursor, limit } = listQueueSchema.parse(input);
  if (queue === "accounts") return { items: [], nextCursor: null };
  const filter: Record<string, unknown> = {
    queue,
    status: status === "open" ? { $in: OPEN_STATUSES } : { $in: ["resolved", "dismissed"] },
  };
  if (cursor) {
    const d = new Date(cursor);
    if (Number.isNaN(d.getTime())) throw errors.validation("Invalid cursor.");
    filter.createdAt = { $lt: d };
  }
  const rows = await ModerationReports()
    .find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1)
    .lean<ReportDoc[]>();
  const page = rows.slice(0, limit);

  const detections = await SpamDetections()
    .find({ _id: { $in: page.flatMap((r) => (r.detectionId ? [r.detectionId] : [])) } })
    .lean<
      {
        _id: Types.ObjectId;
        signals: QueueItemDTO["signals"];
        matches: { subjectId: Types.ObjectId; level: string; similarity: number }[];
      }[]
    >();
  const detById = new Map(detections.map((d) => [d._id.toString(), d]));

  const postIds = new Set<string>();
  const commentIds: string[] = [];
  for (const r of page) {
    if (r.subjectType === "post") postIds.add(r.subjectId.toString());
    else if (r.subjectType === "comment") commentIds.push(r.subjectId.toString());
  }
  for (const d of detections) for (const m of d.matches) postIds.add(m.subjectId.toString());

  const { Comments } = await import("@/modules/comments");
  const commentDocs = commentIds.length
    ? await Comments()
        .find({ _id: { $in: commentIds } })
        .lean<
          { _id: Types.ObjectId; postId: Types.ObjectId; authorUserId: Types.ObjectId; body: string; status: string }[]
        >()
    : [];
  const [posts, refs, names] = await Promise.all([
    listPostsForComparison([...postIds]),
    getPublicPostRefs(commentDocs.map((c) => c.postId.toString())),
    getDisplayNames([
      ...commentDocs.map((c) => c.authorUserId.toString()),
      ...page.flatMap((r) => (r.reporterUserId ? [r.reporterUserId.toString()] : [])),
    ]),
  ]);
  const postById = new Map(posts.map((p) => [p.id, p]));
  const commentById = new Map(commentDocs.map((c) => [c._id.toString(), c]));

  const items = page.map((r): QueueItemDTO => {
    const det = r.detectionId ? detById.get(r.detectionId.toString()) : undefined;
    let subject: QueueItemDTO["subject"] = null;
    const sid = r.subjectId.toString();
    if (r.subjectType === "post") {
      const p = postById.get(sid);
      if (p) {
        subject = {
          type: "post",
          id: sid,
          title: p.title,
          excerpt: p.text.slice(0, 220),
          href: p.path,
          status: p.status,
          authorName: null,
        };
      }
    } else if (r.subjectType === "comment") {
      const c = commentById.get(sid);
      if (c) {
        const ref = refs.get(c.postId.toString());
        subject = {
          type: "comment",
          id: sid,
          title: ref ? `Comment on “${ref.title}”` : "Comment",
          excerpt: c.body.slice(0, 300),
          href: ref ? `${ref.path}#comment-${sid}` : null,
          status: c.status,
          authorName: names.get(c.authorUserId.toString()) ?? null,
        };
      }
    }
    return {
      id: r._id.toString(),
      queue: r.queue,
      source: r.source,
      reason: r.reason,
      details: r.details,
      band: r.band,
      score: r.score,
      priority: r.priority,
      status: r.status,
      createdAt: r.createdAt.toISOString(),
      reporterName: r.reporterUserId ? (names.get(r.reporterUserId.toString()) ?? null) : null,
      subject,
      signals: (det?.signals ?? []).map((s) => ({ ...s, evidence: s.evidence ?? "" })),
      matches: bestMatches(det?.matches ?? [], postById),
      resolution: r.resolution,
    };
  });
  return { items, nextCursor: rows.length > limit ? (page.at(-1)?.createdAt.toISOString() ?? null) : null };
}

const LEVEL_ORDER = ["exact", "normalized", "near", "paragraph", "title"];

/** One entry per matched post: its strongest match. */
function bestMatches(
  matches: { subjectId: Types.ObjectId; level: string; similarity: number }[],
  posts: Map<string, { id: string; title: string; path: string }>,
): QueueItemDTO["matches"] {
  const best = new Map<string, QueueItemDTO["matches"][number]>();
  for (const m of matches) {
    const p = posts.get(m.subjectId.toString());
    if (!p) continue;
    const prev = best.get(p.id);
    if (!prev || LEVEL_ORDER.indexOf(m.level) < LEVEL_ORDER.indexOf(prev.level)) {
      best.set(p.id, { id: p.id, title: p.title, href: p.path, similarity: m.similarity, level: m.level });
    }
  }
  return [...best.values()];
}

/** Accounts whose recent comments were mostly rejected or marked as spam. */
export async function findSuspiciousAccounts(
  limit = 25,
): Promise<{ userId: string; rejected: number; total: number; lastAt: Date }[]> {
  const { Comments } = await import("@/modules/comments");
  const since = new Date(Date.now() - 30 * DAY);
  const rows = await Comments().aggregate<{ _id: Types.ObjectId; total: number; rejected: number; lastAt: Date }>([
    { $match: { createdAt: { $gte: since }, deletedAt: null } },
    {
      $group: {
        _id: "$authorUserId",
        total: { $sum: 1 },
        rejected: { $sum: { $cond: [{ $in: ["$status", ["rejected", "spam"]] }, 1, 0] } },
        lastAt: { $max: "$createdAt" },
      },
    },
    { $match: { rejected: { $gte: 3 } } },
    { $addFields: { ratio: { $divide: ["$rejected", "$total"] } } },
    { $match: { ratio: { $gte: 0.5 } } },
    { $sort: { rejected: -1, lastAt: -1 } },
    { $limit: limit },
  ]);
  return rows.map((r) => ({ userId: r._id.toString(), rejected: r.rejected, total: r.total, lastAt: r.lastAt }));
}

export async function listSuspiciousAccounts(actor: Actor): Promise<SuspiciousAccountDTO[]> {
  requireQueueAccess(actor);
  const rows = await findSuspiciousAccounts(25);
  const names = await getDisplayNames(rows.map((r) => r.userId));
  return rows.map((r) => ({
    userId: r.userId,
    name: names.get(r.userId) ?? "Unknown",
    rejected: r.rejected,
    total: r.total,
    lastAt: r.lastAt.toISOString(),
  }));
}

// ---------------------------------------------------------------------------------------
// Decisions
// ---------------------------------------------------------------------------------------

/**
 * Close a queue item. The decision, its immutable record and the audit entry commit together.
 * Acting on the content itself (approve/reject a post) happens in the post workflow, which has
 * its own permission checks; here a moderator records the outcome of the review.
 */
export async function resolveItem(actor: Actor, input: unknown): Promise<{ status: QueueItemDTO["status"] }> {
  if (!can(actor, "moderation.decide")) throw errors.forbidden();
  const data = resolveItemSchema.parse(input);
  const report = await ModerationReports().findById(data.id).lean<ReportDoc>();
  if (!report) throw errors.notFound("Item not found.");
  if (!OPEN_STATUSES.includes(report.status)) throw errors.conflict("This item was already handled.");

  const status: QueueItemDTO["status"] =
    data.decision === "escalate" ? "escalated" : data.decision === "resolve" ? "resolved" : "dismissed";
  const action = data.decision === "escalate" ? "escalate" : data.decision;
  const now = new Date();

  await withTransaction(async (session) => {
    const res = await ModerationReports().updateOne(
      { _id: report._id, status: { $in: OPEN_STATUSES } },
      {
        $set: {
          status,
          resolution: data.note,
          ...(status === "escalated" ? { priority: "high" } : { resolvedBy: oid(actor.userId), resolvedAt: now }),
        },
      },
      { session },
    );
    if (res.modifiedCount !== 1) throw errors.conflict("This item was already handled.");
    await ModerationActions().create(
      [
        {
          subjectType: report.subjectType,
          subjectId: report.subjectId,
          actorUserId: oid(actor.userId),
          action,
          note: data.note,
          reportId: report._id,
        },
      ],
      { session },
    );
    await recordAudit(
      {
        actor,
        action: `moderation.${action}`,
        targetType: report.subjectType,
        targetId: report.subjectId.toString(),
        meta: { reportId: report._id.toString(), queue: report.queue },
      },
      session,
    );
  });
  return { status };
}

/** Mark a reported/flagged comment as spam and close the item in one step. */
export async function markCommentSpam(actor: Actor, input: unknown): Promise<{ status: QueueItemDTO["status"] }> {
  if (!can(actor, "moderation.decide") || !can(actor, "comment.moderate")) throw errors.forbidden();
  const data = resolveItemSchema.pick({ id: true, note: true }).parse(input);
  const report = await ModerationReports().findById(data.id).lean<ReportDoc>();
  if (!report) throw errors.notFound("Item not found.");
  if (report.subjectType !== "comment") throw errors.unprocessable("Only comments can be marked as spam here.");
  const { moderateComment } = await import("@/modules/comments");
  await moderateComment(actor, { id: report.subjectId.toString(), status: "spam" });
  await ModerationActions().create({
    subjectType: "comment",
    subjectId: report.subjectId,
    actorUserId: oid(actor.userId),
    action: "mark_spam",
    note: data.note,
    reportId: report._id,
  });
  await ModerationReports().updateMany(
    { subjectType: "comment", subjectId: report.subjectId, status: { $in: OPEN_STATUSES } },
    {
      $set: {
        status: "resolved",
        resolution: data.note || "Marked as spam",
        resolvedBy: oid(actor.userId),
        resolvedAt: new Date(),
      },
    },
  );
  await recordAudit({
    actor,
    action: "moderation.mark_spam",
    targetType: "comment",
    targetId: report.subjectId.toString(),
    meta: { reportId: report._id.toString() },
  });
  return { status: "resolved" };
}
