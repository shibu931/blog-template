import "server-only";
import { Types } from "mongoose";
import { diffWords } from "diff";
import { documentToPlainText } from "@/editor/document";
import { escapeRegExp } from "@/lib/search-params";
import { getAuthorsByIds, listAuthorSummaries, type AuthorSummary } from "@/modules/authors";
import { categorySubtreeIds, getCategoriesByIds } from "@/modules/categories";
import { can, type Actor } from "@/modules/rbac";
import { getTagsByIds } from "@/modules/tags";
import { getDisplayNames } from "@/modules/users";
import { cursorPaginate, type CursorPage, type SortDirection } from "@/server/db/pagination";
import { errors } from "@/server/errors";
import { PostRevisions, Posts } from "./model";
import {
  CONTENT_WARNING_LABELS,
  POST_STATUSES,
  type PostSortField,
  type PostStatus,
  type WorkflowAction,
} from "./schemas";
import { accessContext, contentPath, getWorkflowSettings, type PostDoc, type RevisionDoc } from "./service";
import type { PostEditorDTO, PostListItemDTO, RevisionComparisonDTO, RevisionListItemDTO } from "./shared";
import {
  allowedActions,
  canAddEditorialNote,
  canDeletePost,
  canEditContent,
  canReadPost,
  canRestoreRevision,
} from "./workflow";

const READ_ALL = ["post.read.any", "post.update.any", "post.publish.any"] as const;

/** Whether the actor sees every post in admin lists, or only their own. */
export function readsAllPosts(actor: Actor): boolean {
  return READ_ALL.some((p) => can(actor, p));
}

function ownScope(actor: Actor): Record<string, unknown> {
  if (readsAllPosts(actor)) return {};
  if (!can(actor, "post.read.own")) throw errors.forbidden();
  // No author profile yet = no posts yet.
  return {
    authorId: actor.authorId ? new Types.ObjectId(actor.authorId) : new Types.ObjectId("000000000000000000000000"),
  };
}

export interface PostListQuery {
  status?: PostStatus;
  categoryId?: string;
  tagId?: string;
  authorId?: string;
  q?: string;
  /** Trashed posts instead of live ones (needs post.delete.any). */
  trash?: boolean;
  /** Only the actor's own posts, even for editors who can see all. */
  mine?: boolean;
  sort: PostSortField;
  dir: SortDirection;
  after?: string;
  before?: string;
  limit?: number;
}

const LIST_PROJECTION = {
  title: 1,
  slug: 1,
  status: 1,
  authorId: 1,
  categoryId: 1,
  tagIds: 1,
  visibility: 1,
  scheduledAt: 1,
  "live.slug": 1,
  "live.publishedAt": 1,
  "derived.wordCount": 1,
  deletedAt: 1,
  updatedAt: 1,
  createdAt: 1,
} as const;

type ListDoc = Pick<
  PostDoc,
  | "_id"
  | "title"
  | "slug"
  | "status"
  | "authorId"
  | "categoryId"
  | "tagIds"
  | "visibility"
  | "scheduledAt"
  | "derived"
  | "deletedAt"
  | "updatedAt"
  | "createdAt"
> & { live: { slug: string; publishedAt: Date } | null };

async function buildFilter(actor: Actor, query: Omit<PostListQuery, "sort" | "dir" | "after" | "before">) {
  const filter: Record<string, unknown> = { ...ownScope(actor) };
  if (query.trash) {
    if (!can(actor, "post.delete.any")) throw errors.forbidden();
    filter.deletedAt = { $ne: null };
  } else {
    filter.deletedAt = null;
  }
  if (query.mine) {
    filter.authorId = actor.authorId
      ? new Types.ObjectId(actor.authorId)
      : new Types.ObjectId("000000000000000000000000");
  }
  if (query.status && (POST_STATUSES as readonly string[]).includes(query.status)) filter.status = query.status;
  if (query.categoryId) {
    const ids = await categorySubtreeIds(query.categoryId);
    filter.categoryId = { $in: ids };
  }
  if (query.tagId && Types.ObjectId.isValid(query.tagId)) filter.tagIds = new Types.ObjectId(query.tagId);
  if (query.authorId && Types.ObjectId.isValid(query.authorId) && !query.mine && readsAllPosts(actor)) {
    filter.authorId = new Types.ObjectId(query.authorId);
  }
  if (query.q) filter.title = { $regex: escapeRegExp(query.q.trim()), $options: "i" };
  return filter;
}

async function toListItems(docs: ListDoc[], now: Date): Promise<PostListItemDTO[]> {
  const authors = await getAuthorsByIds(docs.map((d) => d.authorId.toString()));
  const categories = await getCategoriesByIds(docs.flatMap((d) => (d.categoryId ? [d.categoryId.toString()] : [])));
  return docs.map((d) => {
    const category = d.categoryId ? categories.get(d.categoryId.toString()) : undefined;
    return {
      id: d._id.toString(),
      title: d.title,
      slug: d.slug,
      status: d.status,
      visibility: d.visibility,
      author: authors.get(d.authorId.toString())?.displayName ?? "Unknown author",
      category: category ? category.breadcrumb.join(" › ") : null,
      tagCount: d.tagIds.length,
      wordCount: d.derived?.wordCount ?? 0,
      publicPath:
        d.live && d.live.publishedAt <= now && d.status !== "archived" && d.status !== "flagged" && !d.deletedAt
          ? contentPath(d.live.slug)
          : null,
      scheduledAt: d.scheduledAt?.toISOString() ?? null,
      publishedAt: d.live?.publishedAt.toISOString() ?? null,
      updatedAt: d.updatedAt.toISOString(),
      createdAt: d.createdAt.toISOString(),
      deletedAt: d.deletedAt?.toISOString() ?? null,
    };
  });
}

/** Admin post list: everything for editors, own posts for authors. */
export async function listPostsForAdmin(
  actor: Actor,
  query: PostListQuery,
  now = new Date(),
): Promise<CursorPage<PostListItemDTO>> {
  const filter = await buildFilter(actor, query);
  const page = await cursorPaginate<ListDoc & Record<string, unknown>>(
    Posts(),
    filter,
    {
      sortField: query.sort,
      sortDir: query.dir,
      limit: query.limit ?? 25,
      after: query.after,
      before: query.before,
    },
    LIST_PROJECTION,
  );
  return { ...page, items: await toListItems(page.items, now) };
}

/** Status counts for the list tabs (same scope as the list). */
export async function countPostsByStatus(
  actor: Actor,
  options: { mine?: boolean } = {},
): Promise<Record<PostStatus | "all" | "trash", number>> {
  const scope = { ...ownScope(actor) };
  if (options.mine) {
    scope.authorId = actor.authorId
      ? new Types.ObjectId(actor.authorId)
      : new Types.ObjectId("000000000000000000000000");
  }
  const rows = await Posts().aggregate<{ _id: PostStatus; n: number }>([
    { $match: { ...scope, deletedAt: null } },
    { $group: { _id: "$status", n: { $sum: 1 } } },
  ]);
  const out = Object.fromEntries([...POST_STATUSES, "all", "trash"].map((s) => [s, 0])) as Record<
    PostStatus | "all" | "trash",
    number
  >;
  for (const r of rows) {
    out[r._id] = r.n;
    out.all += r.n;
  }
  if (can(actor, "post.delete.any")) {
    out.trash = await Posts().countDocuments({ ...scope, deletedAt: { $ne: null } });
  }
  return out;
}

/** Command palette search (titles; same scope as the list). */
export async function searchPostsForActor(
  actor: Actor,
  q: string,
  limit = 8,
): Promise<{ id: string; title: string; status: PostStatus }[]> {
  if (!readsAllPosts(actor) && !can(actor, "post.read.own")) return [];
  const term = q.trim();
  if (!term) return [];
  const docs = await Posts()
    .find(
      { ...ownScope(actor), deletedAt: null, title: { $regex: escapeRegExp(term), $options: "i" } },
      { title: 1, status: 1 },
    )
    .sort({ updatedAt: -1, _id: -1 })
    .limit(limit)
    .lean<Pick<PostDoc, "_id" | "title" | "status">[]>();
  return docs.map((d) => ({ id: d._id.toString(), title: d.title, status: d.status }));
}

/** Everything the editor page needs, including what this actor may do next. */
export async function getPostForEditor(actor: Actor, id: string, now = new Date()): Promise<PostEditorDTO> {
  if (!Types.ObjectId.isValid(id)) throw errors.notFound("Post not found.");
  const settings = await getWorkflowSettings();
  const post = await Posts().findById(id).lean<PostDoc>();
  if (!post) throw errors.notFound("Post not found.");
  const ctx = accessContext(actor, post, settings);
  if (!canReadPost(ctx)) throw errors.notFound("Post not found.");

  const [authors, tags, names] = await Promise.all([
    getAuthorsByIds([post.authorId.toString()]),
    getTagsByIds(post.tagIds.map(String)),
    getDisplayNames(post.editorialNotes.map((n) => n.by.toString())),
  ]);
  const author = authors.get(post.authorId.toString());
  // Effective status: a scheduled post whose time has passed is already public.
  const effectiveStatus: PostStatus =
    post.status === "scheduled" && post.live && post.live.publishedAt <= now ? "published" : post.status;
  const actions: WorkflowAction[] = [...allowedActions({ ...ctx, status: effectiveStatus })];

  return {
    id: post._id.toString(),
    version: post.version,
    status: post.status,
    effectiveStatus,
    title: post.title,
    subtitle: post.subtitle,
    slug: post.slug,
    excerpt: post.excerpt,
    body: documentToPlainText(post.content.doc),
    doc: post.content.doc,
    categoryId: post.categoryId?.toString() ?? null,
    tags: post.tagIds.flatMap((t) => {
      const tag = tags.get(t.toString());
      return tag ? [{ id: tag.id, name: tag.name }] : [];
    }),
    visibility: post.visibility,
    featuredMediaId: post.featuredMediaId?.toString() ?? null,
    seo: {
      title: post.seo.title,
      description: post.seo.description,
      canonicalUrl: post.seo.canonicalUrl,
      focusKeyword: post.seo.focusKeyword,
      noindex: post.seo.noindex,
    },
    source: { type: post.source.type, url: post.source.url, attribution: post.source.attribution },
    series: { title: post.series?.title ?? "", part: post.series?.part ?? null },
    contentWarnings: [...(post.contentWarnings ?? [])],
    provenance: post.provenance
      ? {
          importId: post.provenance.importId.toString(),
          rightsStatus: post.provenance.rightsStatus,
          publishable: post.provenance.publishable,
        }
      : null,
    derived: {
      wordCount: post.derived.wordCount,
      charCount: post.derived.charCount,
      readingTimeMin: post.derived.readingTimeMin,
      toc: post.derived.toc.map((t) => ({ id: t.id, level: t.level, text: t.text })),
      linkCount: post.derived.linkCount,
      externalLinkCount: post.derived.externalLinkCount,
    },
    author: author ? { id: author.id, displayName: author.displayName } : null,
    isOwner: ctx.isOwner,
    live: post.live
      ? {
          slug: post.live.slug,
          publishedAt: post.live.publishedAt.toISOString(),
          updatedAt: post.live.updatedAt.toISOString(),
          isPublic:
            post.live.publishedAt <= now && post.status !== "archived" && post.status !== "flagged" && !post.deletedAt,
          matchesWorkingCopy: !!post.headRevisionId && post.live.revisionId.equals(post.headRevisionId),
        }
      : null,
    scheduledAt: post.scheduledAt?.toISOString() ?? null,
    revisionCount: post.revisionCount,
    deletedAt: post.deletedAt?.toISOString() ?? null,
    notes: post.editorialNotes
      .slice()
      .reverse()
      .map((n) => ({
        id: n._id.toString(),
        by: names.get(n.by.toString()) ?? "Former user",
        kind: n.kind,
        text: n.text,
        at: n.at.toISOString(),
      })),
    can: {
      edit: canEditContent(ctx),
      delete: canDeletePost(ctx),
      restoreRevision: canRestoreRevision(ctx),
      addNote: canAddEditorialNote(ctx),
      restoreFromTrash: !!post.deletedAt && can(actor, "post.delete.any"),
    },
    actions,
    settings,
    createdAt: post.createdAt.toISOString(),
    updatedAt: post.updatedAt.toISOString(),
  };
}

async function readablePost(actor: Actor, postId: string): Promise<PostDoc> {
  if (!Types.ObjectId.isValid(postId)) throw errors.notFound("Post not found.");
  const post = await Posts().findById(postId).lean<PostDoc>();
  if (!post) throw errors.notFound("Post not found.");
  const ctx = accessContext(actor, post, await getWorkflowSettings());
  if (!canReadPost(ctx)) throw errors.notFound("Post not found.");
  return post;
}

export async function listRevisions(actor: Actor, postId: string): Promise<RevisionListItemDTO[]> {
  const post = await readablePost(actor, postId);
  const revs = await PostRevisions()
    .find({ postId: post._id }, { content: 0, text: 0 })
    .sort({ number: -1 })
    .limit(500)
    .lean<Omit<RevisionDoc, "content" | "text">[]>();
  const names = await getDisplayNames(revs.map((r) => r.authorUserId.toString()));
  return revs.map((r) => ({
    id: r._id.toString(),
    number: r.number,
    reason: r.reason,
    restoredFrom: r.restoredFrom,
    title: r.title,
    wordCount: r.wordCount,
    by: names.get(r.authorUserId.toString()) ?? "Former user",
    createdAt: r.createdAt.toISOString(),
    isHead: !!post.headRevisionId && r._id.equals(post.headRevisionId),
    isLive: !!post.live && r._id.equals(post.live.revisionId),
  }));
}

/**
 * Word-level diff of two revisions of the same post, plus the metadata fields that changed.
 * `from` is the older side.
 */
export async function compareRevisions(
  actor: Actor,
  postId: string,
  fromId: string,
  toId: string,
): Promise<RevisionComparisonDTO> {
  const post = await readablePost(actor, postId);
  if (!Types.ObjectId.isValid(fromId) || !Types.ObjectId.isValid(toId)) throw errors.notFound("Revision not found.");
  const revs = await PostRevisions()
    .find({ postId: post._id, _id: { $in: [new Types.ObjectId(fromId), new Types.ObjectId(toId)] } })
    .lean<RevisionDoc[]>();
  const from = revs.find((r) => r._id.equals(fromId));
  const to = revs.find((r) => r._id.equals(toId));
  if (!from || !to) throw errors.notFound("Revision not found.");

  const [categories, tags, names] = await Promise.all([
    getCategoriesByIds([from.meta.categoryId, to.meta.categoryId].flatMap((c) => (c ? [c.toString()] : []))),
    getTagsByIds([...from.meta.tagIds, ...to.meta.tagIds].map(String)),
    getDisplayNames([from.authorUserId.toString(), to.authorUserId.toString()]),
  ]);
  const categoryLabel = (id: Types.ObjectId | null) =>
    id ? (categories.get(id.toString())?.breadcrumb.join(" › ") ?? "Deleted category") : "None";
  const tagLabel = (ids: Types.ObjectId[]) =>
    ids
      .map((t) => tags.get(t.toString())?.name ?? "Deleted tag")
      .sort()
      .join(", ") || "None";

  const fields: RevisionComparisonDTO["fields"] = [];
  const push = (label: string, a: string, b: string) => {
    if (a !== b) fields.push({ label, from: a, to: b });
  };
  push("Title", from.title, to.title);
  push("Subtitle", from.subtitle, to.subtitle);
  push("Slug", from.slug, to.slug);
  push("Excerpt", from.excerpt, to.excerpt);
  push("Category", categoryLabel(from.meta.categoryId), categoryLabel(to.meta.categoryId));
  push("Tags", tagLabel(from.meta.tagIds), tagLabel(to.meta.tagIds));
  push("Visibility", from.meta.visibility, to.meta.visibility);
  const seriesLabel = (r: RevisionDoc) => {
    const { title = "", part = null } = r.meta.series ?? {};
    return [title, part !== null ? `part ${part}` : ""].filter(Boolean).join(", ") || "None";
  };
  push("Series", seriesLabel(from), seriesLabel(to));
  const warningsLabel = (r: RevisionDoc) =>
    (r.meta.contentWarnings ?? []).map((w) => CONTENT_WARNING_LABELS[w]).join(", ") || "None";
  push("Content warnings", warningsLabel(from), warningsLabel(to));
  push("SEO title", from.seo.title, to.seo.title);
  push("SEO description", from.seo.description, to.seo.description);
  push("Canonical URL", from.seo.canonicalUrl, to.seo.canonicalUrl);
  push("Focus keyword", from.seo.focusKeyword, to.seo.focusKeyword);
  push("No-index", String(from.seo.noindex), String(to.seo.noindex));

  const summary = (r: RevisionDoc) => ({
    id: r._id.toString(),
    number: r.number,
    by: names.get(r.authorUserId.toString()) ?? "Former user",
    createdAt: r.createdAt.toISOString(),
  });
  return {
    from: summary(from),
    to: summary(to),
    fields,
    body: diffWords(from.text, to.text).map((part) => ({
      value: part.value,
      kind: part.added ? "added" : part.removed ? "removed" : "same",
    })),
  };
}

/** Author filter options for editors (authors with profiles). */
export async function listAuthorFilterOptions(actor: Actor): Promise<AuthorSummary[]> {
  if (!readsAllPosts(actor)) return [];
  return listAuthorSummaries();
}

// ---------------------------------------------------------------------------------------
// Author dashboard (Phase 6)
// ---------------------------------------------------------------------------------------

export interface AuthorPostStatsDTO {
  byStatus: Record<PostStatus, number>;
  total: number;
  words: number;
  trashed: number;
  lastPublishedAt: string | null;
  recent: { id: string; title: string; status: PostStatus; updatedAt: string }[];
}

/**
 * Real figures about one author's posts. Allowed for the author themself and for roles that
 * read any post or any author's analytics; anyone else gets NOT_FOUND (no existence leak).
 * Views and engagement arrive with analytics (Phase 9).
 */
export async function getAuthorPostStats(actor: Actor, authorId: string): Promise<AuthorPostStatsDTO> {
  if (!Types.ObjectId.isValid(authorId)) throw errors.notFound("Author not found.");
  const own = actor.authorId === authorId;
  if (!own && !can(actor, "post.read.any") && !can(actor, "analytics.author.any")) {
    throw errors.notFound("Author not found.");
  }
  const id = new Types.ObjectId(authorId);
  const [groups, trashed, recent, lastLive] = await Promise.all([
    Posts().aggregate<{ _id: PostStatus; n: number; words: number }>([
      { $match: { authorId: id, deletedAt: null } },
      { $group: { _id: "$status", n: { $sum: 1 }, words: { $sum: "$derived.wordCount" } } },
    ]),
    Posts().countDocuments({ authorId: id, deletedAt: { $ne: null } }),
    Posts()
      .find({ authorId: id, deletedAt: null })
      .sort({ updatedAt: -1, _id: -1 })
      .limit(5)
      .select("title status updatedAt")
      .lean<{ _id: Types.ObjectId; title: string; status: PostStatus; updatedAt: Date }[]>(),
    Posts()
      .findOne({ authorId: id, deletedAt: null, live: { $ne: null } })
      .sort({ "live.publishedAt": -1 })
      .select("live.publishedAt")
      .lean<{ live?: { publishedAt: Date } }>(),
  ]);
  const byStatus = Object.fromEntries(POST_STATUSES.map((s) => [s, 0])) as Record<PostStatus, number>;
  let total = 0;
  let words = 0;
  for (const g of groups) {
    byStatus[g._id] = g.n;
    total += g.n;
    words += g.words;
  }
  return {
    byStatus,
    total,
    words,
    trashed,
    lastPublishedAt: lastLive?.live?.publishedAt ? lastLive.live.publishedAt.toISOString() : null,
    recent: recent.map((p) => ({
      id: p._id.toString(),
      title: p.title,
      status: p.status,
      updatedAt: p.updatedAt.toISOString(),
    })),
  };
}

/** Posts (not in the trash) whose working or live copy uses the library image. */
export async function countPostsUsingMedia(mediaId: string): Promise<number> {
  if (!Types.ObjectId.isValid(mediaId)) return 0;
  return Posts().countDocuments({
    deletedAt: null,
    $or: [
      { "derived.mediaIds": mediaId },
      { "live.derived.mediaIds": mediaId },
      { featuredMediaId: mediaId },
      { "live.featuredMediaId": mediaId },
    ],
  });
}

/** Per-image post counts for a page of the media library. */
export async function getMediaUsage(mediaIds: string[]): Promise<Map<string, number>> {
  const valid = mediaIds.filter((id) => Types.ObjectId.isValid(id));
  const usage = new Map<string, number>(valid.map((id) => [id, 0]));
  if (valid.length === 0) return usage;
  const ids = valid.map((id) => new Types.ObjectId(id));
  const rows = await Posts()
    .find(
      {
        deletedAt: null,
        $or: [
          { "derived.mediaIds": { $in: ids } },
          { "live.derived.mediaIds": { $in: ids } },
          { featuredMediaId: { $in: ids } },
          { "live.featuredMediaId": { $in: ids } },
        ],
      },
      { "derived.mediaIds": 1, "live.derived.mediaIds": 1, featuredMediaId: 1, "live.featuredMediaId": 1 },
    )
    .lean<
      {
        derived?: { mediaIds?: Types.ObjectId[] };
        featuredMediaId?: Types.ObjectId | null;
        live?: { derived?: { mediaIds?: Types.ObjectId[] }; featuredMediaId?: Types.ObjectId | null } | null;
      }[]
    >();
  for (const row of rows) {
    const used = new Set(
      [
        ...(row.derived?.mediaIds ?? []),
        ...(row.live?.derived?.mediaIds ?? []),
        ...(row.featuredMediaId ? [row.featuredMediaId] : []),
        ...(row.live?.featuredMediaId ? [row.live.featuredMediaId] : []),
      ].map((id) => id.toString()),
    );
    for (const id of used) if (usage.has(id)) usage.set(id, (usage.get(id) ?? 0) + 1);
  }
  return usage;
}

/** Every library image used by a non-deleted post (for "unused" filtering). Bounded by the library size. */
export async function listUsedMediaIds(): Promise<string[]> {
  const [working, live, cover, liveCover] = await Promise.all([
    Posts().distinct("derived.mediaIds", { deletedAt: null }),
    Posts().distinct("live.derived.mediaIds", { deletedAt: null }),
    Posts().distinct("featuredMediaId", { deletedAt: null }),
    Posts().distinct("live.featuredMediaId", { deletedAt: null }),
  ]);
  return [...new Set([...working, ...live, ...cover, ...liveCover].filter(Boolean).map((id) => String(id)))];
}

export interface PostBasics {
  id: string;
  title: string;
  slug: string;
  authorId: string;
  categoryId: string | null;
  published: boolean;
}

type BasicsDoc = {
  _id: Types.ObjectId;
  title: string;
  slug: string;
  authorId: Types.ObjectId;
  categoryId: Types.ObjectId | null;
  live: unknown;
};

const toBasics = (d: BasicsDoc): PostBasics => ({
  id: d._id.toString(),
  title: d.title,
  slug: d.slug,
  authorId: d.authorId.toString(),
  categoryId: d.categoryId?.toString() ?? null,
  published: !!d.live,
});

/** Identity facts for analytics pages. No permission check: callers authorize with their own rules. */
export async function getPostBasics(id: string): Promise<PostBasics | null> {
  if (!Types.ObjectId.isValid(id)) return null;
  const d = await Posts()
    .findOne({ _id: id }, { title: 1, slug: 1, authorId: 1, categoryId: 1, live: 1 })
    .lean<BasicsDoc>();
  return d ? toBasics(d) : null;
}

export async function listPostBasics(ids: string[]): Promise<Map<string, PostBasics>> {
  const valid = ids.filter((id) => Types.ObjectId.isValid(id));
  if (valid.length === 0) return new Map();
  const docs = await Posts()
    .find({ _id: { $in: valid } }, { title: 1, slug: 1, authorId: 1, categoryId: 1, live: 1 })
    .lean<BasicsDoc[]>();
  return new Map(docs.map((d) => [d._id.toString(), toBasics(d)]));
}

export async function listPostIdsByAuthor(authorId: string): Promise<string[]> {
  if (!Types.ObjectId.isValid(authorId)) return [];
  const rows = await Posts().find({ authorId }, { _id: 1 }).limit(5000).lean<{ _id: Types.ObjectId }[]>();
  return rows.map((r) => r._id.toString());
}

export interface PostForAnalysis {
  id: string;
  title: string;
  slug: string;
  status: PostStatus;
  authorId: string;
  excerpt: string;
  seoTitle: string;
  seoDescription: string;
  text: string;
  links: string[];
  updatedAt: Date;
}

function collectHrefs(node: unknown, out: string[]): void {
  if (Array.isArray(node)) return void node.forEach((n) => collectHrefs(n, out));
  if (typeof node !== "object" || node === null) return;
  const o = node as Record<string, unknown>;
  if (o.type === "link" && typeof (o.attrs as { href?: unknown } | undefined)?.href === "string") {
    out.push((o.attrs as { href: string }).href);
  }
  for (const v of Object.values(o)) if (typeof v === "object") collectHrefs(v, out);
}

type AnalysisDoc = {
  _id: Types.ObjectId;
  title: string;
  slug: string;
  status: PostStatus;
  authorId: Types.ObjectId;
  excerpt: string;
  seo?: { title?: string; description?: string };
  text?: string;
  content: { doc: unknown };
  updatedAt: Date;
};

/** Content facts for the moderation analyzer. No permission check: callers authorize themselves. */
export async function getPostForAnalysis(id: string): Promise<PostForAnalysis | null> {
  if (!Types.ObjectId.isValid(id)) return null;
  const d = await Posts().findOne({ _id: id, deletedAt: null }).select("+text").lean<AnalysisDoc>();
  if (!d) return null;
  const links: string[] = [];
  collectHrefs(d.content.doc, links);
  return {
    id: d._id.toString(),
    title: d.title,
    slug: d.slug,
    status: d.status,
    authorId: d.authorId.toString(),
    excerpt: d.excerpt,
    seoTitle: d.seo?.title ?? "",
    seoDescription: d.seo?.description ?? "",
    text: d.text ?? "",
    links,
    updatedAt: d.updatedAt,
  };
}

export interface PostComparisonDTO {
  id: string;
  title: string;
  status: PostStatus;
  text: string;
  path: string;
}

/** Title, status and text of other posts, for exact similarity checks of duplicate candidates. */
export async function listPostsForComparison(ids: string[]): Promise<PostComparisonDTO[]> {
  const valid = ids.filter((id) => Types.ObjectId.isValid(id));
  if (valid.length === 0) return [];
  const docs = await Posts()
    .find({ _id: { $in: valid }, deletedAt: null })
    .select("+text title status slug")
    .lean<{ _id: Types.ObjectId; title: string; status: PostStatus; text?: string; slug: string }[]>();
  return docs.map((d) => ({
    id: d._id.toString(),
    title: d.title,
    status: d.status,
    text: d.text ?? "",
    path: `/admin/posts/${d._id.toString()}`,
  }));
}

/** Ids of every non-deleted post with this exact title hash source (used for title duplicates). */
export async function listRecentPostTitles(
  excludeId: string,
  limit = 2000,
): Promise<{ id: string; title: string; status: PostStatus }[]> {
  const rows = await Posts()
    .find({ deletedAt: null, _id: { $ne: excludeId } }, { title: 1, status: 1 })
    .sort({ _id: -1 })
    .limit(limit)
    .lean<{ _id: Types.ObjectId; title: string; status: PostStatus }[]>();
  return rows.map((r) => ({ id: r._id.toString(), title: r.title, status: r.status }));
}

/** Recent activity of an author, for abuse signals. */
export async function getAuthorRecentActivity(
  authorId: string,
  now = new Date(),
): Promise<{ createdLastHour: number; rejectedLast30Days: number }> {
  if (!Types.ObjectId.isValid(authorId)) return { createdLastHour: 0, rejectedLast30Days: 0 };
  const id = new Types.ObjectId(authorId);
  const [createdLastHour, rejectedLast30Days] = await Promise.all([
    Posts().countDocuments({ authorId: id, createdAt: { $gte: new Date(now.getTime() - 3_600_000) } }),
    Posts().countDocuments({
      authorId: id,
      status: "rejected",
      deletedAt: null,
      updatedAt: { $gte: new Date(now.getTime() - 30 * 86_400_000) },
    }),
  ]);
  return { createdLastHour, rejectedLast30Days };
}

/** Which of these posts still exist (not in the trash). */
export async function listExistingPostIds(ids: string[]): Promise<Set<string>> {
  const valid = ids.filter((id) => Types.ObjectId.isValid(id));
  if (valid.length === 0) return new Set();
  const rows = await Posts()
    .find({ _id: { $in: valid }, deletedAt: null }, { _id: 1 })
    .lean<{ _id: Types.ObjectId }[]>();
  return new Set(rows.map((r) => r._id.toString()));
}
