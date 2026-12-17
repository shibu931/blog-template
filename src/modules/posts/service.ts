import "server-only";
import { createHash } from "node:crypto";
import { Types, type ClientSession } from "mongoose";
import {
  CONTENT_SCHEMA_VERSION,
  collectHtmlBlocks,
  deriveContent,
  documentToPlainText,
  plainTextToDocument,
  type DerivedContent,
  type PostDocument,
} from "@/editor/document";
import { prepareDocument } from "@/editor/validate";
import { slugify, uniqueSlug } from "@/lib/slug";
import { recordAudit } from "@/modules/audit";
import { ensureAuthorForUser, getAuthorsByIds } from "@/modules/authors";
import { categoryExists, setCategoryPostCounts } from "@/modules/categories";
import { findUsableMediaIds } from "@/modules/media";
import { notifyUser, type NewNotification } from "@/modules/notifications";
import { can, type Actor } from "@/modules/rbac";
import { findRedirect, recordMove } from "@/modules/redirects";
import { getSettings } from "@/modules/settings";
import { getTagsByIds, setTagPostCounts } from "@/modules/tags";
import { withTransaction } from "@/server/db/transaction";
import { errors } from "@/server/errors";
import { enqueueJob } from "@/server/jobs/queue";
import { logger } from "@/server/log/logger";
import { PostAutosaves, PostRevisions, Posts } from "./model";
import type { AutosaveDTO } from "./shared";
import {
  autosaveSchema,
  createPostSchema,
  editorialNoteSchema,
  MAX_SCHEDULE_AHEAD_MS,
  MIN_SCHEDULE_LEAD_MS,
  restoreRevisionSchema,
  transitionSchema,
  updatePostSchema,
  type ContentWarning,
  type PostSeo,
  type PostSeries,
  type PostStatus,
  type PostVisibility,
  type SourceType,
  type WorkflowAction,
} from "./schemas";
import {
  allowedActions,
  canAddEditorialNote,
  canDeletePost,
  canEditContent,
  canReadPost,
  canRestoreRevision,
  statusAfterEdit,
  targetStatus,
  type PostAccessContext,
  type WorkflowSettings,
} from "./workflow";

// ---------------------------------------------------------------------------------------
// Document types (lean)
// ---------------------------------------------------------------------------------------

type StoredDerived = Omit<DerivedContent, "text">;

export interface LiveDoc {
  revisionId: Types.ObjectId;
  slug: string;
  title: string;
  subtitle: string;
  excerpt: string;
  content: { doc: PostDocument; schemaVersion: number };
  derived: StoredDerived;
  seo: PostSeo;
  categoryId: Types.ObjectId | null;
  tagIds: Types.ObjectId[];
  visibility: PostVisibility;
  featuredMediaId?: Types.ObjectId | null;
  series?: PostSeries;
  contentWarnings?: ContentWarning[];
  publishedAt: Date;
  updatedAt: Date;
}

export interface NoteDoc {
  _id: Types.ObjectId;
  by: Types.ObjectId;
  text: string;
  kind: "note" | "submit" | "approve" | "reject" | "flag" | "unflag";
  at: Date;
}

export interface PostDoc {
  _id: Types.ObjectId;
  title: string;
  subtitle: string;
  slug: string;
  excerpt: string;
  content: { doc: PostDocument; schemaVersion: number };
  text?: string;
  derived: StoredDerived;
  authorId: Types.ObjectId;
  categoryId: Types.ObjectId | null;
  tagIds: Types.ObjectId[];
  visibility: PostVisibility;
  featuredMediaId?: Types.ObjectId | null;
  seo: PostSeo;
  source: { type: SourceType; url: string; attribution: string };
  /** Missing on posts saved before series and warnings existed. */
  series?: PostSeries;
  contentWarnings?: ContentWarning[];
  provenance?: ImportProvenance | null;
  status: PostStatus;
  flaggedFrom: PostStatus | null;
  scheduledAt: Date | null;
  firstPublishedAt: Date | null;
  live: LiveDoc | null;
  headRevisionId: Types.ObjectId | null;
  revisionCount: number;
  version: number;
  editorialNotes: NoteDoc[];
  lastEditedBy: Types.ObjectId | null;
  deletedAt: Date | null;
  deletedBy: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface RevisionDoc {
  _id: Types.ObjectId;
  postId: Types.ObjectId;
  number: number;
  authorUserId: Types.ObjectId;
  reason: "create" | "save" | "restore";
  restoredFrom: number | null;
  title: string;
  subtitle: string;
  slug: string;
  excerpt: string;
  content: { doc: PostDocument; schemaVersion: number };
  text: string;
  wordCount: number;
  seo: PostSeo;
  meta: {
    categoryId: Types.ObjectId | null;
    tagIds: Types.ObjectId[];
    visibility: PostVisibility;
    series?: PostSeries;
    contentWarnings?: ContentWarning[];
  };
  contentHash: string;
  createdAt: Date;
}

// ---------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------

export const contentPath = (slug: string) => `/content/${slug}`;

/** A post drafted by the Story Importer, and whether its rights allow publishing. */
export interface ImportProvenance {
  importId: Types.ObjectId;
  rightsStatus: string;
  publishable: boolean;
}

export const IMPORT_RIGHTS_BLOCK_MESSAGE =
  "This post was imported and its rights are not verified for publishing. A Super Admin must record the permission or licence in the Story Importer first.";

/** Refuses to make an imported post public while its rights are unverified, disputed or rejected. */
function assertPublishable(post: Pick<PostDoc, "provenance">): void {
  if (post.provenance && !post.provenance.publishable) throw errors.unprocessable(IMPORT_RIGHTS_BLOCK_MESSAGE);
}

const seriesOf = (x: { series?: PostSeries | null }): PostSeries => ({
  title: x.series?.title ?? "",
  part: x.series?.part ?? null,
});
const warningsOf = (x: { contentWarnings?: ContentWarning[] | null }): ContentWarning[] => [
  ...(x.contentWarnings ?? []),
];

const NOTES_KEPT = 200;

export async function getWorkflowSettings(): Promise<WorkflowSettings> {
  const s = await getSettings("workflow");
  return { requireReview: s.requireReview, publishOnApprove: s.publishOnApprove };
}

export function isOwner(actor: Actor, post: Pick<PostDoc, "authorId">): boolean {
  return !!actor.authorId && post.authorId.equals(actor.authorId);
}

export function accessContext(actor: Actor, post: PostDoc, settings: WorkflowSettings): PostAccessContext {
  return {
    status: post.status,
    isOwner: isOwner(actor, post),
    hasLive: !!post.live,
    everPublished: !!post.firstPublishedAt,
    deleted: !!post.deletedAt,
    permissions: actor.permissions,
    settings,
  };
}

function oid(id: string): Types.ObjectId {
  return new Types.ObjectId(id);
}

async function loadPost(id: string, session?: ClientSession, withText = false): Promise<PostDoc> {
  if (!Types.ObjectId.isValid(id)) throw errors.notFound("Post not found.");
  const query = Posts()
    .findById(id)
    .session(session ?? null);
  if (withText) query.select("+text");
  const doc = await query.lean<PostDoc>();
  if (!doc) throw errors.notFound("Post not found.");
  return doc;
}

/** Loads a post the actor may read; anything else is "not found" (no existence leak). */
async function loadReadable(actor: Actor, id: string, settings: WorkflowSettings, session?: ClientSession) {
  const post = await loadPost(id, session);
  const ctx = accessContext(actor, post, settings);
  if (!canReadPost(ctx)) throw errors.notFound("Post not found.");
  return { post, ctx };
}

interface Snapshot {
  title: string;
  subtitle: string;
  slug: string;
  excerpt: string;
  doc: PostDocument;
  seo: PostSeo;
  categoryId: string | null;
  tagIds: string[];
  visibility: PostVisibility;
  series: PostSeries;
  contentWarnings: ContentWarning[];
}

/** Stable hash of everything a revision records. Equal hash = nothing to snapshot. */
export function snapshotHash(s: Snapshot): string {
  const seo = {
    title: s.seo.title,
    description: s.seo.description,
    canonicalUrl: s.seo.canonicalUrl,
    focusKeyword: s.seo.focusKeyword,
    noindex: s.seo.noindex,
  };
  return createHash("sha256")
    .update(
      JSON.stringify([
        s.title,
        s.subtitle,
        s.slug,
        s.excerpt,
        s.doc,
        seo,
        s.categoryId,
        [...s.tagIds].sort(),
        s.visibility,
        // Appended only when set, so snapshots of posts without them hash as before.
        ...(s.series.title || s.series.part !== null ? [{ series: [s.series.title, s.series.part] }] : []),
        ...(s.contentWarnings.length > 0 ? [{ warnings: [...s.contentWarnings].sort() }] : []),
      ]),
    )
    .digest("hex");
}

function snapshotOf(post: PostDoc): Snapshot {
  return {
    title: post.title,
    subtitle: post.subtitle,
    slug: post.slug,
    excerpt: post.excerpt,
    doc: post.content.doc,
    seo: post.seo,
    categoryId: post.categoryId?.toString() ?? null,
    tagIds: post.tagIds.map(String),
    visibility: post.visibility,
    series: seriesOf(post),
    contentWarnings: warningsOf(post),
  };
}

function storedDerived(d: DerivedContent): StoredDerived {
  return {
    wordCount: d.wordCount,
    charCount: d.charCount,
    readingTimeMin: d.readingTimeMin,
    toc: d.toc,
    linkCount: d.linkCount,
    externalLinkCount: d.externalLinkCount,
    mediaIds: d.mediaIds,
  };
}

/** Every image in the body must exist in the library (a deleted or invented id is refused). */
async function assertMediaUsable(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const usable = await findUsableMediaIds(ids);
  if (ids.some((id) => !usable.has(id))) {
    throw errors.validation("An image in this post is no longer in the media library.", {
      doc: ["An image in this post is no longer in the media library."],
    });
  }
}

const slugFieldError = (message: string) => errors.validation("Check the highlighted fields.", { slug: [message] });

/**
 * Whether `slug` is free for post `selfId`: no other post uses it (working or live slug) and
 * no redirect from its URL leads to another post's current address.
 */
async function slugAvailable(slug: string, selfId: Types.ObjectId | null, session?: ClientSession): Promise<boolean> {
  const clash = await Posts()
    .exists({ ...(selfId ? { _id: { $ne: selfId } } : {}), $or: [{ slug }, { "live.slug": slug }] })
    .session(session ?? null);
  if (clash) return false;
  const redirect = await findRedirect(contentPath(slug));
  if (!redirect) return true;
  if (!selfId) return false;
  const self = await Posts()
    .findById(selfId, { "live.slug": 1 })
    .session(session ?? null)
    .lean<Pick<PostDoc, "live">>();
  return !!self?.live && redirect.to === contentPath(self.live.slug);
}

async function validateTaxonomy(
  categoryId: string | null,
  tagIds: string[],
  session: ClientSession,
): Promise<string[]> {
  if (categoryId && !(await categoryExists(categoryId, session))) {
    throw errors.validation("Check the highlighted fields.", { categoryId: ["That category no longer exists."] });
  }
  const unique = [...new Set(tagIds)];
  const found = await getTagsByIds(unique, session);
  if (found.size !== unique.length) {
    throw errors.validation("Check the highlighted fields.", { tagIds: ["Some tags no longer exist."] });
  }
  return unique;
}

/** Recomputes `postCount` (non-deleted posts) for the given categories and tags. */
export async function recountTaxonomy(
  categoryIds: (Types.ObjectId | string | null | undefined)[],
  tagIds: (Types.ObjectId | string)[],
  session?: ClientSession,
): Promise<void> {
  const cats = [...new Set(categoryIds.filter((c): c is Types.ObjectId | string => !!c).map(String))];
  const tags = [...new Set(tagIds.map(String))];
  const categoryCounts = new Map<string, number>();
  for (const id of cats) {
    categoryCounts.set(
      id,
      await Posts()
        .countDocuments({ categoryId: oid(id), deletedAt: null })
        .session(session ?? null),
    );
  }
  const tagCounts = new Map<string, number>();
  for (const id of tags) {
    tagCounts.set(
      id,
      await Posts()
        .countDocuments({ tagIds: oid(id), deletedAt: null })
        .session(session ?? null),
    );
  }
  await setCategoryPostCounts(categoryCounts, session);
  await setTagPostCounts(tagCounts, session);
}

async function createRevision(
  post: Pick<PostDoc, "_id" | "revisionCount">,
  actor: Actor,
  s: Snapshot,
  text: string,
  wordCount: number,
  reason: RevisionDoc["reason"],
  session: ClientSession,
  restoredFrom: number | null = null,
): Promise<{ id: Types.ObjectId; number: number }> {
  const number = post.revisionCount + 1;
  const [rev] = await PostRevisions().create(
    [
      {
        postId: post._id,
        number,
        authorUserId: oid(actor.userId),
        reason,
        restoredFrom,
        title: s.title,
        subtitle: s.subtitle,
        slug: s.slug,
        excerpt: s.excerpt,
        content: { doc: s.doc, schemaVersion: CONTENT_SCHEMA_VERSION },
        text,
        wordCount,
        seo: s.seo,
        meta: {
          categoryId: s.categoryId ? oid(s.categoryId) : null,
          tagIds: s.tagIds.map(oid),
          visibility: s.visibility,
          series: s.series,
          contentWarnings: s.contentWarnings,
        },
        contentHash: snapshotHash(s),
      },
    ],
    { session },
  );
  return { id: rev!._id, number };
}

async function authorUserIdOf(post: Pick<PostDoc, "authorId">): Promise<string | null> {
  const authors = await getAuthorsByIds([post.authorId.toString()]);
  return authors.get(post.authorId.toString())?.userId ?? null;
}

async function notifyAuthor(
  actor: Actor | null,
  post: PostDoc,
  n: NewNotification,
  session: ClientSession,
): Promise<void> {
  const userId = await authorUserIdOf(post);
  if (!userId || userId === actor?.userId) return;
  await notifyUser(
    userId,
    { ...n, link: `/admin/posts/${post._id.toString()}`, data: { postId: post._id.toString() } },
    session,
  );
}

// ---------------------------------------------------------------------------------------
// Create / update
// ---------------------------------------------------------------------------------------

/**
 * `provenance` is for the Story Importer only (it checks its own permission first): it is
 * not part of the input schema, so no form or action can set it.
 */
export async function createPost(
  actor: Actor,
  input: unknown,
  options: { provenance?: { importId: string; rightsStatus: string; publishable: boolean } } = {},
): Promise<{ id: string; version: number }> {
  if (!can(actor, "post.create")) throw errors.forbidden();
  const data = createPostSchema.parse(input);
  // Idempotent and race-safe on its own; done before the transaction so its retry logic applies.
  const author = await ensureAuthorForUser(actor.userId);

  const doc =
    data.doc === undefined
      ? plainTextToDocument(data.body)
      : prepareDocument(data.doc, { canHtmlBlock: can(actor, "post.htmlBlock") });
  const derived = deriveContent(doc);
  await assertMediaUsable([...derived.mediaIds, ...(data.featuredMediaId ? [data.featuredMediaId] : [])]);

  return withTransaction(async (session) => {
    const tagIds = await validateTaxonomy(data.categoryId, data.tagIds, session);
    let slug: string;
    if (data.slug) {
      if (!(await slugAvailable(data.slug, null, session)))
        throw slugFieldError("Another post already uses this slug.");
      slug = data.slug;
    } else {
      const base = slugify(data.title) || "post";
      slug = await uniqueSlug(base, async (candidate) => !(await slugAvailable(candidate, null, session)));
    }

    const _id = new Types.ObjectId();
    const snapshot: Snapshot = {
      title: data.title,
      subtitle: data.subtitle,
      slug,
      excerpt: data.excerpt,
      doc,
      seo: data.seo,
      categoryId: data.categoryId,
      tagIds,
      visibility: data.visibility,
      series: data.series,
      contentWarnings: data.contentWarnings,
    };
    const rev = await createRevision(
      { _id, revisionCount: 0 },
      actor,
      snapshot,
      derived.text,
      derived.wordCount,
      "create",
      session,
    );
    await Posts().create(
      [
        {
          _id,
          title: data.title,
          subtitle: data.subtitle,
          slug,
          excerpt: data.excerpt,
          content: { doc, schemaVersion: CONTENT_SCHEMA_VERSION },
          text: derived.text,
          derived: storedDerived(derived),
          authorId: oid(author.id),
          categoryId: data.categoryId ? oid(data.categoryId) : null,
          tagIds: tagIds.map(oid),
          visibility: data.visibility,
          featuredMediaId: data.featuredMediaId ? oid(data.featuredMediaId) : null,
          seo: data.seo,
          source: data.source,
          series: data.series,
          contentWarnings: data.contentWarnings,
          provenance: options.provenance ? { ...options.provenance, importId: oid(options.provenance.importId) } : null,
          status: "draft",
          headRevisionId: rev.id,
          revisionCount: rev.number,
          version: 0,
          lastEditedBy: oid(actor.userId),
        },
      ],
      { session },
    );
    await recountTaxonomy([data.categoryId], tagIds, session);
    await recordAudit(
      {
        actor,
        action: "post.created",
        targetType: "post",
        targetId: _id.toString(),
        meta: { slug, title: data.title },
      },
      session,
    );
    return { id: _id.toString(), version: 0 };
  });
}

export interface SaveResult {
  version: number;
  status: PostStatus;
  slug: string;
  revisionCreated: boolean;
}

/**
 * Saves the working copy. Rejects stale saves (CONFLICT) via `baseVersion`. A revision is
 * written only when something a revision records changed; editing approved/published
 * content returns it to draft unless the editor may publish anything. The public copy is
 * never touched here.
 */
export async function updatePost(actor: Actor, input: unknown): Promise<SaveResult> {
  const data = updatePostSchema.parse(input);
  const settings = await getWorkflowSettings();

  return withTransaction(async (session) => {
    const { post, ctx } = await loadReadable(actor, data.id, settings, session);
    if (!canEditContent(ctx)) throw errors.forbidden("This post can't be edited right now.");
    if (post.version !== data.baseVersion) throw errors.conflict();

    const doc =
      data.doc === undefined
        ? plainTextToDocument(data.body)
        : prepareDocument(data.doc, {
            canHtmlBlock: can(actor, "post.htmlBlock"),
            existingHtml: collectHtmlBlocks(post.content.doc),
          });
    const derived = deriveContent(doc);
    const featuredId = data.featuredMediaId ?? null;
    const featuredChanged = featuredId !== (post.featuredMediaId?.toString() ?? null);
    await assertMediaUsable([...derived.mediaIds, ...(featuredChanged && featuredId ? [featuredId] : [])]);

    const tagIds = await validateTaxonomy(data.categoryId, data.tagIds, session);
    const slug = data.slug ?? post.slug;
    if (slug !== post.slug && !(await slugAvailable(slug, post._id, session))) {
      throw slugFieldError("Another post already uses this slug.");
    }

    const next: Snapshot = {
      title: data.title,
      subtitle: data.subtitle,
      slug,
      excerpt: data.excerpt,
      doc,
      seo: data.seo,
      categoryId: data.categoryId,
      tagIds,
      visibility: data.visibility,
      series: data.series,
      contentWarnings: data.contentWarnings,
    };
    const changed = snapshotHash(next) !== snapshotHash(snapshotOf(post));
    const sourceChanged =
      JSON.stringify(data.source) !==
      JSON.stringify({
        type: post.source.type,
        url: post.source.url,
        attribution: post.source.attribution,
      });
    if (!changed && !sourceChanged && !featuredChanged) {
      return { version: post.version, status: post.status, slug: post.slug, revisionCreated: false };
    }

    const status = changed ? statusAfterEdit(ctx) : post.status;
    const set: Record<string, unknown> = {
      source: data.source,
      featuredMediaId: featuredId ? oid(featuredId) : null,
      status,
      lastEditedBy: oid(actor.userId),
    };
    let revisionCreated = false;
    if (changed) {
      const rev = await createRevision(post, actor, next, derived.text, derived.wordCount, "save", session);
      revisionCreated = true;
      Object.assign(set, {
        title: data.title,
        subtitle: data.subtitle,
        slug,
        excerpt: data.excerpt,
        content: { doc, schemaVersion: CONTENT_SCHEMA_VERSION },
        text: derived.text,
        derived: storedDerived(derived),
        categoryId: data.categoryId ? oid(data.categoryId) : null,
        tagIds: tagIds.map(oid),
        visibility: data.visibility,
        series: data.series,
        contentWarnings: data.contentWarnings,
        seo: data.seo,
        headRevisionId: rev.id,
        revisionCount: rev.number,
      });
    }
    const res = await Posts().updateOne(
      { _id: post._id, version: data.baseVersion },
      { $set: set, $inc: { version: 1 } },
      { session },
    );
    if (res.modifiedCount !== 1) throw errors.conflict();

    if (changed) {
      await recountTaxonomy([post.categoryId, data.categoryId], [...post.tagIds, ...tagIds], session);
    }
    const changes: Record<string, [unknown, unknown]> = {};
    if (post.title !== data.title) changes.title = [post.title, data.title];
    if (post.slug !== slug) changes.slug = [post.slug, slug];
    if (post.status !== status) changes.status = [post.status, status];
    await recordAudit(
      {
        actor,
        action: "post.updated",
        targetType: "post",
        targetId: data.id,
        changes,
        meta: revisionCreated ? { revision: post.revisionCount + 1 } : { sourceOnly: true },
      },
      session,
    );
    return { version: post.version + 1, status, slug, revisionCreated };
  });
}

// ---------------------------------------------------------------------------------------
// Workflow
// ---------------------------------------------------------------------------------------

/**
 * A scheduled post whose time has come is already public (public queries compare
 * `live.publishedAt` with now); this records the fact in its status. Idempotent; used by
 * the job and before any transition so actions always see the effective status.
 */
async function settleScheduled(post: PostDoc, now: Date, session: ClientSession): Promise<PostDoc> {
  if (post.status !== "scheduled" || !post.live || post.live.publishedAt > now) return post;
  const res = await Posts().updateOne(
    { _id: post._id, status: "scheduled" },
    { $set: { status: "published", scheduledAt: null } },
    { session },
  );
  if (res.modifiedCount === 1) {
    await recordAudit(
      {
        actor: null,
        action: "post.published",
        targetType: "post",
        targetId: post._id.toString(),
        meta: { scheduled: true, publishedAt: post.live.publishedAt.toISOString() },
      },
      session,
    );
    await notifyAuthor(null, post, { type: "post.published", title: `"${post.title}" is now live.` }, session);
  }
  return { ...post, status: "published", scheduledAt: null };
}

/** Builds the public copy from the working copy. */
async function makeLive(post: PostDoc, publishedAt: Date, now: Date, session: ClientSession): Promise<LiveDoc> {
  if (!post.headRevisionId) throw new Error(`post ${post._id.toString()} has no revision`);
  assertPublishable(post);
  if (!(await slugAvailable(post.slug, post._id, session))) {
    throw errors.unprocessable("Another post uses this post's URL. Change the slug before publishing.");
  }
  if (post.live && post.live.slug !== post.slug) {
    await recordMove(contentPath(post.live.slug), contentPath(post.slug), session);
  }
  return {
    revisionId: post.headRevisionId,
    slug: post.slug,
    title: post.title,
    subtitle: post.subtitle,
    excerpt: post.excerpt,
    content: post.content,
    derived: post.derived,
    seo: post.seo,
    categoryId: post.categoryId,
    tagIds: post.tagIds,
    visibility: post.visibility,
    featuredMediaId: post.featuredMediaId ?? null,
    series: seriesOf(post),
    contentWarnings: warningsOf(post),
    // Republishing keeps the original publication date; `updatedAt` shows the change.
    publishedAt: post.live?.publishedAt ?? publishedAt,
    updatedAt: now,
  };
}

/** The public copy plus its search text (kept beside `live` so list queries never load it). */
async function liveFields(
  post: PostDoc,
  publishedAt: Date,
  now: Date,
  session: ClientSession,
): Promise<{ live: LiveDoc; liveText: string }> {
  return {
    live: await makeLive(post, publishedAt, now, session),
    liveText: documentToPlainText(post.content.doc).slice(0, 60_000),
  };
}

export interface TransitionResult {
  status: PostStatus;
}

const NOTE_KINDS: Partial<Record<WorkflowAction, NoteDoc["kind"]>> = {
  submit: "submit",
  approve: "approve",
  reject: "reject",
  flag: "flag",
  unflag: "unflag",
};

export async function applyTransition(actor: Actor, input: unknown, now = new Date()): Promise<TransitionResult> {
  const data = transitionSchema.parse(input);
  const settings = await getWorkflowSettings();

  // Record a due schedule first, in its own transaction, so it sticks even when the
  // requested transition is then refused.
  await publishDueScheduledPosts(now, data.id);

  let scheduleJob: { postId: string; runAt: Date } | null = null;
  const result = await withTransaction(async (session) => {
    scheduleJob = null;
    const loaded = await loadReadable(actor, data.id, settings, session);
    const post = await settleScheduled(loaded.post, now, session);
    const ctx = accessContext(actor, post, settings);
    if (!allowedActions(ctx).has(data.action)) {
      throw errors.forbidden("That action isn't available for this post right now.");
    }

    const set: Record<string, unknown> = {};
    let status: PostStatus;
    if (data.action === "unflag") {
      status = post.flaggedFrom ?? "draft";
      set.flaggedFrom = null;
    } else {
      status = targetStatus(data.action, settings);
    }

    switch (data.action) {
      case "publish":
        Object.assign(set, await liveFields(post, now, now, session));
        set.scheduledAt = null;
        set.firstPublishedAt = post.firstPublishedAt ?? now;
        break;
      case "approve":
        if (status === "published") {
          Object.assign(set, await liveFields(post, now, now, session));
          set.firstPublishedAt = post.firstPublishedAt ?? now;
        }
        break;
      case "schedule": {
        const at = data.scheduledAt;
        if (Number.isNaN(at.getTime())) {
          throw errors.validation("Check the highlighted fields.", { scheduledAt: ["Pick a date and time."] });
        }
        if (at.getTime() < now.getTime() + MIN_SCHEDULE_LEAD_MS) {
          throw errors.validation("Check the highlighted fields.", {
            scheduledAt: ["Pick a time at least a minute from now, or publish now."],
          });
        }
        if (at.getTime() > now.getTime() + MAX_SCHEDULE_AHEAD_MS) {
          throw errors.validation("Check the highlighted fields.", { scheduledAt: ["Pick a time within a year."] });
        }
        Object.assign(set, await liveFields(post, at, now, session));
        set.scheduledAt = at;
        set.firstPublishedAt = post.firstPublishedAt ?? at;
        scheduleJob = { postId: post._id.toString(), runAt: at };
        break;
      }
      case "unschedule":
        // Scheduling is only possible without a live copy, so withdrawing it removes it.
        set.live = null;
        set.liveText = "";
        set.scheduledAt = null;
        if (
          post.firstPublishedAt &&
          post.scheduledAt &&
          post.firstPublishedAt.getTime() === post.scheduledAt.getTime()
        ) {
          set.firstPublishedAt = null;
        }
        break;
      case "archive":
        set.live = null;
        set.liveText = "";
        set.scheduledAt = null;
        break;
      case "flag":
        set.flaggedFrom = post.status;
        break;
    }
    set.status = status;

    const kind = NOTE_KINDS[data.action];
    const noteText = "note" in data ? data.note : "";
    const update: Record<string, unknown> = { $set: set };
    if (kind && noteText) {
      update.$push = {
        editorialNotes: { $each: [{ by: oid(actor.userId), text: noteText, kind, at: now }], $slice: -NOTES_KEPT },
      };
    }
    const res = await Posts().updateOne({ _id: post._id, status: post.status }, update, { session });
    if (res.modifiedCount !== 1) throw errors.conflict();

    await recordAudit(
      {
        actor,
        action: `post.${data.action === "unflag" ? "unflagged" : pastTense(data.action)}`,
        targetType: "post",
        targetId: data.id,
        changes: { status: [post.status, status] },
        meta: data.action === "schedule" ? { scheduledAt: data.scheduledAt.toISOString() } : null,
      },
      session,
    );

    const title = post.title;
    switch (data.action) {
      case "approve":
        await notifyAuthor(
          actor,
          post,
          {
            type: "post.approved",
            title: status === "published" ? `"${title}" was approved and published.` : `"${title}" was approved.`,
            body: noteText || null,
          },
          session,
        );
        break;
      case "reject":
        await notifyAuthor(
          actor,
          post,
          { type: "post.rejected", title: `Changes requested on "${title}".`, body: noteText },
          session,
        );
        break;
      case "publish":
        await notifyAuthor(actor, post, { type: "post.published", title: `"${title}" is now live.` }, session);
        break;
      case "schedule":
        await notifyAuthor(
          actor,
          post,
          {
            type: "post.scheduled",
            title: `"${title}" is scheduled for ${data.scheduledAt.toISOString().replace("T", " ").slice(0, 16)} UTC.`,
          },
          session,
        );
        break;
      case "flag":
        await notifyAuthor(
          actor,
          post,
          { type: "post.flagged", title: `"${title}" was put on hold by moderation.`, body: noteText },
          session,
        );
        break;
      case "unflag":
        await notifyAuthor(
          actor,
          post,
          { type: "post.unflagged", title: `The moderation hold on "${title}" was lifted.` },
          session,
        );
        break;
    }
    return { status };
  });

  const job = scheduleJob as { postId: string; runAt: Date } | null;
  if (job) {
    // After commit (a retried transaction must not enqueue twice). If this fails, the post
    // still goes live on time (public queries compare times); the status is settled by
    // the next transition or the daily sweep.
    try {
      await enqueueJob(
        "posts.publishScheduled",
        { postId: job.postId },
        { runAt: job.runAt, dedupeKey: `posts.publishScheduled:${job.postId}:${job.runAt.getTime()}` },
      );
    } catch (err) {
      logger.error({ err, postId: job.postId }, "failed to enqueue scheduled publish");
    }
  }
  return result;
}

function pastTense(action: Exclude<WorkflowAction, "unflag">): string {
  const map: Record<Exclude<WorkflowAction, "unflag">, string> = {
    submit: "submitted",
    withdraw: "withdrawn",
    approve: "approved",
    reject: "rejected",
    publish: "published",
    schedule: "scheduled",
    unschedule: "unscheduled",
    archive: "archived",
    unarchive: "unarchived",
    flag: "flagged",
  };
  return map[action];
}

/** Job/sweep entry point: settles scheduled posts whose time has come. Idempotent. */
export async function publishDueScheduledPosts(now = new Date(), postId?: string): Promise<number> {
  const filter: Record<string, unknown> = { status: "scheduled", "live.publishedAt": { $lte: now }, deletedAt: null };
  if (postId) {
    if (!Types.ObjectId.isValid(postId)) return 0;
    filter._id = oid(postId);
  }
  const due = await Posts().find(filter, { _id: 1 }).limit(200).lean<{ _id: Types.ObjectId }[]>();
  let settled = 0;
  for (const { _id } of due) {
    const changed = await withTransaction(async (session) => {
      const post = await loadPost(_id.toString(), session);
      const after = await settleScheduled(post, now, session);
      return after.status !== post.status;
    });
    if (changed) settled++;
  }
  return settled;
}

/**
 * Records a new rights decision on a post drafted by the Story Importer (which checks its
 * own permission first). When publishing is no longer allowed, a scheduled post is taken
 * off the schedule; a post already public stays public and is reported, so the Super Admin
 * decides whether to archive it. Runs in the caller's transaction, beside the rights change.
 */
export async function updateImportProvenance(
  actor: Actor,
  postId: string,
  provenance: { importId: string; rightsStatus: string; publishable: boolean },
  session: ClientSession,
  now = new Date(),
): Promise<{ unscheduled: boolean; livePublic: boolean }> {
  if (!Types.ObjectId.isValid(postId)) return { unscheduled: false, livePublic: false };
  const found = await Posts().findById(postId).session(session).lean<PostDoc>();
  if (!found) return { unscheduled: false, livePublic: false };
  const post = await settleScheduled(found, now, session);
  const set: Record<string, unknown> = {
    provenance: { ...provenance, importId: oid(provenance.importId) },
  };
  const unscheduled = !provenance.publishable && post.status === "scheduled";
  if (unscheduled) {
    const settings = await getWorkflowSettings();
    Object.assign(set, {
      live: null,
      liveText: "",
      scheduledAt: null,
      status: targetStatus("unschedule", settings),
    });
    if (post.firstPublishedAt && post.scheduledAt && post.firstPublishedAt.getTime() === post.scheduledAt.getTime()) {
      set.firstPublishedAt = null;
    }
  }
  await Posts().updateOne({ _id: post._id }, { $set: set }, { session });
  if (unscheduled) {
    await recordAudit(
      {
        actor,
        action: "post.unscheduled",
        targetType: "post",
        targetId: postId,
        changes: { status: [post.status, set.status] },
        meta: { reason: "import_rights", rightsStatus: provenance.rightsStatus },
      },
      session,
    );
  }
  const livePublic = !provenance.publishable && !!post.live && post.status === "published" && !post.deletedAt;
  return { unscheduled, livePublic };
}

// ---------------------------------------------------------------------------------------
// Editorial notes
// ---------------------------------------------------------------------------------------

export async function addEditorialNote(actor: Actor, input: unknown, now = new Date()): Promise<void> {
  const data = editorialNoteSchema.parse(input);
  const settings = await getWorkflowSettings();
  await withTransaction(async (session) => {
    const { post, ctx } = await loadReadable(actor, data.id, settings, session);
    if (!canAddEditorialNote(ctx)) throw errors.forbidden();
    await Posts().updateOne(
      { _id: post._id },
      {
        $push: {
          editorialNotes: {
            $each: [{ by: oid(actor.userId), text: data.text, kind: "note", at: now }],
            $slice: -NOTES_KEPT,
          },
        },
      },
      { session },
    );
    await notifyAuthor(
      actor,
      post,
      { type: "post.note", title: `New editorial note on "${post.title}".`, body: data.text },
      session,
    );
  });
}

// ---------------------------------------------------------------------------------------
// Trash
// ---------------------------------------------------------------------------------------

/**
 * Moves a post to the trash: it leaves the public site and every list at once. Its URL
 * stays reserved (slug index) so a restore cannot collide.
 */
export async function deletePost(actor: Actor, id: string, now = new Date()): Promise<void> {
  const settings = await getWorkflowSettings();
  await withTransaction(async (session) => {
    const { post, ctx } = await loadReadable(actor, id, settings, session);
    if (!canDeletePost(ctx)) throw errors.forbidden();
    await Posts().updateOne(
      { _id: post._id, deletedAt: null },
      { $set: { deletedAt: now, deletedBy: oid(actor.userId), live: null, liveText: "", scheduledAt: null } },
      { session },
    );
    await recountTaxonomy([post.categoryId], post.tagIds, session);
    await recordAudit(
      {
        actor,
        action: "post.deleted",
        targetType: "post",
        targetId: id,
        meta: { title: post.title, wasLive: !!post.live },
      },
      session,
    );
  });
}

/** Restores a trashed post as a draft (it must pass the workflow again to go public). */
export async function restorePost(actor: Actor, id: string): Promise<void> {
  if (!can(actor, "post.delete.any")) throw errors.notFound("Post not found.");
  await withTransaction(async (session) => {
    const post = await loadPost(id, session);
    if (!post.deletedAt) throw errors.unprocessable("This post is not in the trash.");
    await Posts().updateOne(
      { _id: post._id },
      {
        $set: {
          deletedAt: null,
          deletedBy: null,
          status: "draft",
          flaggedFrom: null,
          live: null,
          liveText: "",
          scheduledAt: null,
        },
        $inc: { version: 1 },
      },
      { session },
    );
    await recountTaxonomy([post.categoryId], post.tagIds, session);
    await recordAudit({ actor, action: "post.restored", targetType: "post", targetId: id }, session);
  });
}

// ---------------------------------------------------------------------------------------
// Revisions
// ---------------------------------------------------------------------------------------

/** Restores a revision into the working copy as a new revision (history is never rewritten). */
export async function restoreRevision(actor: Actor, input: unknown): Promise<SaveResult> {
  const data = restoreRevisionSchema.parse(input);
  const settings = await getWorkflowSettings();
  return withTransaction(async (session) => {
    const { post, ctx } = await loadReadable(actor, data.id, settings, session);
    if (!canRestoreRevision(ctx)) throw errors.forbidden();
    if (post.version !== data.baseVersion) throw errors.conflict();
    const rev = await PostRevisions()
      .findOne({ _id: oid(data.revisionId), postId: post._id })
      .session(session)
      .lean<RevisionDoc>();
    if (!rev) throw errors.notFound("Revision not found.");

    // Taxonomy may have changed since: drop what no longer exists rather than fail.
    const categoryId =
      rev.meta.categoryId && (await categoryExists(rev.meta.categoryId.toString(), session))
        ? rev.meta.categoryId.toString()
        : null;
    const existingTags = await getTagsByIds(rev.meta.tagIds.map(String), session);
    const tagIds = rev.meta.tagIds.map(String).filter((t) => existingTags.has(t));
    const slug = rev.slug === post.slug || (await slugAvailable(rev.slug, post._id, session)) ? rev.slug : post.slug;

    const snapshot: Snapshot = {
      title: rev.title,
      subtitle: rev.subtitle,
      slug,
      excerpt: rev.excerpt,
      doc: rev.content.doc,
      seo: rev.seo,
      categoryId,
      tagIds,
      visibility: rev.meta.visibility,
      series: seriesOf(rev.meta),
      contentWarnings: warningsOf(rev.meta),
    };
    if (snapshotHash(snapshot) === snapshotHash(snapshotOf(post))) {
      throw errors.unprocessable("The post already matches this revision.");
    }
    const derived = deriveContent(rev.content.doc);
    const created = await createRevision(
      post,
      actor,
      snapshot,
      derived.text,
      derived.wordCount,
      "restore",
      session,
      rev.number,
    );
    const status = statusAfterEdit(ctx);
    const res = await Posts().updateOne(
      { _id: post._id, version: data.baseVersion },
      {
        $set: {
          title: snapshot.title,
          subtitle: snapshot.subtitle,
          slug,
          excerpt: snapshot.excerpt,
          content: { doc: snapshot.doc, schemaVersion: CONTENT_SCHEMA_VERSION },
          text: derived.text,
          derived: storedDerived(derived),
          categoryId: categoryId ? oid(categoryId) : null,
          tagIds: tagIds.map(oid),
          visibility: snapshot.visibility,
          series: snapshot.series,
          contentWarnings: snapshot.contentWarnings,
          seo: snapshot.seo,
          status,
          headRevisionId: created.id,
          revisionCount: created.number,
          lastEditedBy: oid(actor.userId),
        },
        $inc: { version: 1 },
      },
      { session },
    );
    if (res.modifiedCount !== 1) throw errors.conflict();
    await recountTaxonomy([post.categoryId, categoryId], [...post.tagIds, ...tagIds], session);
    await recordAudit(
      {
        actor,
        action: "post.revision_restored",
        targetType: "post",
        targetId: data.id,
        meta: { restoredFrom: rev.number, revision: created.number },
      },
      session,
    );
    return { version: post.version + 1, status, slug, revisionCreated: true };
  });
}

// ---------------------------------------------------------------------------------------
// Taxonomy orchestration (called by category/tag delete actions, inside their transaction)
// ---------------------------------------------------------------------------------------

/** Moves every post (trashed included) from one category to another (or to none). */
export async function reassignCategoryPosts(
  fromId: string,
  toId: string | null,
  session: ClientSession,
): Promise<{ moved: number; remaining: number }> {
  if (toId === fromId) throw errors.unprocessable("Choose a different category.");
  if (toId && !(await categoryExists(toId, session))) throw errors.notFound("Target category not found.");
  const from = oid(fromId);
  const to = toId ? oid(toId) : null;
  const res = await Posts().updateMany({ categoryId: from }, { $set: { categoryId: to } }, { session });
  await Posts().updateMany({ "live.categoryId": from }, { $set: { "live.categoryId": to } }, { session });
  await recountTaxonomy([fromId, toId], [], session);
  const remaining = await Posts().countDocuments({ categoryId: from }).session(session);
  return { moved: res.modifiedCount, remaining };
}

/** Removes a tag from every post (working and live copies). */
export async function removeTagFromPosts(tagId: string, session: ClientSession): Promise<number> {
  const id = oid(tagId);
  const res = await Posts().updateMany({ tagIds: id }, { $pull: { tagIds: id } }, { session });
  await Posts().updateMany({ "live.tagIds": id }, { $pull: { "live.tagIds": id } }, { session });
  return res.modifiedCount;
}

// ---------------------------------------------------------------------------------------
// Autosave (recovery drafts; never a revision, never public)
// ---------------------------------------------------------------------------------------

/** Stores the caller's unsaved editor state. The document goes through the same validation as a save. */
export async function saveAutosave(actor: Actor, input: unknown): Promise<{ savedAt: string }> {
  const data = autosaveSchema.parse(input);
  const settings = await getWorkflowSettings();
  const { post, ctx } = await loadReadable(actor, data.id, settings);
  if (!canEditContent(ctx)) throw errors.forbidden("This post can't be edited right now.");
  const doc = prepareDocument(data.doc, {
    canHtmlBlock: can(actor, "post.htmlBlock"),
    existingHtml: collectHtmlBlocks(post.content.doc),
  });
  const savedAt = new Date();
  // The post was saved after this draft began (an autosave still in flight when the author
  // pressed Save): the saved copy already holds those edits, so a recovery draft would be stale.
  if (data.baseVersion < post.version) return { savedAt: savedAt.toISOString() };
  await PostAutosaves().updateOne(
    { postId: post._id, userId: oid(actor.userId) },
    {
      $set: {
        baseVersion: data.baseVersion,
        title: data.title,
        subtitle: data.subtitle,
        excerpt: data.excerpt,
        doc,
        savedAt,
      },
    },
    { upsert: true },
  );
  return { savedAt: savedAt.toISOString() };
}

/** The caller's own autosave for a post they can still read, or null. */
export async function getAutosave(actor: Actor, id: string): Promise<AutosaveDTO | null> {
  const settings = await getWorkflowSettings();
  const { post, ctx } = await loadReadable(actor, id, settings);
  if (!canEditContent(ctx)) return null;
  const saved = await PostAutosaves()
    .findOne({ postId: post._id, userId: oid(actor.userId) })
    .lean<{
      baseVersion: number;
      title: string;
      subtitle: string;
      excerpt: string;
      doc: PostDocument;
      savedAt: Date;
    }>();
  if (!saved) return null;
  return {
    baseVersion: saved.baseVersion,
    title: saved.title,
    subtitle: saved.subtitle,
    excerpt: saved.excerpt,
    doc: saved.doc,
    savedAt: saved.savedAt.toISOString(),
    stale: saved.baseVersion !== post.version,
  };
}

export async function clearAutosave(actor: Actor, id: string): Promise<void> {
  if (!Types.ObjectId.isValid(id)) return;
  await PostAutosaves().deleteOne({ postId: oid(id), userId: oid(actor.userId) });
}
