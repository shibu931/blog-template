import "server-only";
import { Types } from "mongoose";
import { slugSchema } from "@/lib/slug";
import { getAuthorsByIds } from "@/modules/authors";
import { categorySubtreeIds, getCategoriesByIds } from "@/modules/categories";
import { getMediaByIds } from "@/modules/media";
import { findRedirect } from "@/modules/redirects";
import { getTagsByIds } from "@/modules/tags";
import { Posts } from "./model";
import { contentPath, type LiveDoc, type PostDoc } from "./service";
import type { PublicPostDTO, PublicPostSummaryDTO } from "./shared";

/**
 * The one definition of "readers can see this post" (spec test 3). Every public read goes
 * through it:
 *  - a public copy exists (only publish/schedule create one, after the workflow allowed it);
 *  - its publication time has come (scheduled posts appear exactly on time, whatever the
 *    cron cadence);
 *  - it is not archived or on a moderation hold;
 *  - it is not in the trash.
 * The working copy (drafts, pending edits) is never read by public code.
 */
export function publicPostFilter(now: Date): Record<string, unknown> {
  return {
    deletedAt: null,
    live: { $ne: null },
    "live.publishedAt": { $lte: now },
    status: { $nin: ["archived", "flagged"] },
  };
}

type PublicDoc = Pick<PostDoc, "_id" | "authorId"> & { live: LiveDoc; snippet?: string };

/** Characters of body text loaded per listed post: enough for a line or two on a card. */
export const SNIPPET_CHARS = 240;

/** List queries never load the body, and only the first few hundred characters of the search text. */
const SUMMARY_PROJECTION = {
  authorId: 1,
  "live.revisionId": 1,
  "live.slug": 1,
  "live.title": 1,
  "live.subtitle": 1,
  "live.excerpt": 1,
  "live.derived.readingTimeMin": 1,
  "live.seo": 1,
  "live.categoryId": 1,
  "live.tagIds": 1,
  "live.visibility": 1,
  "live.featuredMediaId": 1,
  "live.series": 1,
  "live.contentWarnings": 1,
  "live.publishedAt": 1,
  "live.updatedAt": 1,
  // Only the start of the body, and only of public posts: members-only text never reaches a card.
  snippet: {
    $cond: [
      { $eq: ["$live.visibility", "public"] },
      { $substrCP: [{ $ifNull: ["$liveText", ""] }, 0, SNIPPET_CHARS + 40] },
      "",
    ],
  },
} as const;

/** Whitespace collapsed, cut at a word boundary. */
export function toSnippet(text: string, max = SNIPPET_CHARS): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s.,;:!?-]+$/, "")}…`;
}

async function toSummaries(docs: PublicDoc[]): Promise<PublicPostSummaryDTO[]> {
  const full = await toPublicDTOs(docs);
  return full.map(({ doc: _doc, toc: _toc, wordCount: _words, ...summary }, i) => ({
    ...summary,
    snippet: toSnippet(docs[i]!.snippet ?? ""),
  }));
}

async function toPublicDTOs(docs: PublicDoc[]): Promise<PublicPostDTO[]> {
  const [authors, categories, tags, media] = await Promise.all([
    getAuthorsByIds(docs.map((d) => d.authorId.toString())),
    getCategoriesByIds(docs.flatMap((d) => (d.live.categoryId ? [d.live.categoryId.toString()] : []))),
    getTagsByIds(docs.flatMap((d) => d.live.tagIds.map(String))),
    getMediaByIds(docs.flatMap((d) => (d.live.featuredMediaId ? [d.live.featuredMediaId.toString()] : []))),
  ]);
  return docs.map((d) => {
    const live = d.live;
    const author = authors.get(d.authorId.toString());
    const category = live.categoryId ? categories.get(live.categoryId.toString()) : undefined;
    const cover = live.featuredMediaId ? media.get(live.featuredMediaId.toString()) : undefined;
    return {
      id: d._id.toString(),
      slug: live.slug,
      path: contentPath(live.slug),
      title: live.title,
      subtitle: live.subtitle,
      excerpt: live.excerpt,
      doc: live.content?.doc ?? { type: "doc", content: [] },
      readingTimeMin: live.derived?.readingTimeMin ?? 0,
      wordCount: live.derived?.wordCount ?? 0,
      toc: (live.derived?.toc ?? []).map((t) => ({ id: t.id, level: t.level, text: t.text })),
      seo: {
        title: live.seo.title,
        description: live.seo.description,
        canonicalUrl: live.seo.canonicalUrl,
        focusKeyword: live.seo.focusKeyword,
        noindex: live.seo.noindex,
      },
      visibility: live.visibility,
      author: author ? { name: author.displayName, slug: author.slug } : null,
      category: category ? { name: category.name, path: category.path, breadcrumb: category.breadcrumb } : null,
      tags: live.tagIds.flatMap((t) => {
        const tag = tags.get(t.toString());
        return tag ? [{ name: tag.name, slug: tag.slug }] : [];
      }),
      featuredImage: cover ? { id: cover.id, alt: cover.alt, width: cover.width, height: cover.height } : null,
      series: { title: live.series?.title ?? "", part: live.series?.part ?? null },
      contentWarnings: [...(live.contentWarnings ?? [])],
      publishedAt: live.publishedAt.toISOString(),
      updatedAt: live.updatedAt.toISOString(),
    };
  });
}

export type PublicPostLookup =
  { kind: "post"; post: PublicPostDTO } | { kind: "redirect"; to: string; permanent: boolean } | { kind: "missing" };

/**
 * Resolves `/content/<slug>`: the public post, a redirect left by a slug change, or nothing.
 * Members-only posts are returned with their visibility; the page decides what to show.
 */
export async function getPublicPostBySlug(slug: string, now = new Date()): Promise<PublicPostLookup> {
  const parsed = slugSchema.safeParse(slug);
  if (parsed.success) {
    const doc = await Posts()
      .findOne({ ...publicPostFilter(now), "live.slug": parsed.data }, { authorId: 1, live: 1 })
      .lean<PublicDoc>();
    if (doc) return { kind: "post", post: (await toPublicDTOs([doc]))[0]! };
  }
  const redirect = await findRedirect(contentPath(slug));
  if (redirect) return { kind: "redirect", to: redirect.to, permanent: redirect.type === 301 };
  return { kind: "missing" };
}

export interface PublicListQuery {
  categoryId?: string;
  /** Include posts of subcategories (default true). */
  includeSubcategories?: boolean;
  tagId?: string;
  authorId?: string;
  limit?: number;
  /** Publication time of the last post of the previous page. */
  before?: Date;
}

/** Newest-first public listing. Unlisted and members-only posts are not listed. */
export async function listPublicPosts(query: PublicListQuery = {}, now = new Date()): Promise<PublicPostSummaryDTO[]> {
  const filter: Record<string, unknown> = { ...publicPostFilter(now), "live.visibility": "public" };
  if (query.before) filter["live.publishedAt"] = { $lte: now, $lt: query.before };
  if (query.categoryId) {
    filter["live.categoryId"] =
      query.includeSubcategories === false
        ? Types.ObjectId.isValid(query.categoryId)
          ? new Types.ObjectId(query.categoryId)
          : null
        : { $in: await categorySubtreeIds(query.categoryId) };
  }
  if (query.tagId && Types.ObjectId.isValid(query.tagId)) filter["live.tagIds"] = new Types.ObjectId(query.tagId);
  if (query.authorId && Types.ObjectId.isValid(query.authorId)) filter.authorId = new Types.ObjectId(query.authorId);
  const docs = await Posts()
    .find(filter, SUMMARY_PROJECTION)
    .sort({ "live.publishedAt": -1, _id: -1 })
    .limit(Math.min(Math.max(query.limit ?? 20, 1), 50))
    .lean<PublicDoc[]>();
  return toSummaries(docs);
}

/**
 * Full-text search over the public copies (title, excerpt, body), best match first.
 * MongoDB `$text` works on Atlas and locally; Atlas Search can replace it later behind this
 * function. Only listed (public-visibility) posts are returned.
 */
export async function searchPublicPosts(q: string, limit = 20, now = new Date()): Promise<PublicPostSummaryDTO[]> {
  const term = q.trim().slice(0, 100);
  if (term.length < 2) return [];
  const docs = await Posts()
    .find(
      { ...publicPostFilter(now), "live.visibility": "public", $text: { $search: term } },
      { ...SUMMARY_PROJECTION, score: { $meta: "textScore" } },
    )
    .sort({ score: { $meta: "textScore" }, "live.publishedAt": -1 })
    .limit(Math.min(Math.max(limit, 1), 50))
    .lean<PublicDoc[]>();
  return toSummaries(docs);
}

/** Other listed posts sharing tags or the category, most overlap first, then newest. */
export async function getRelatedPosts(postId: string, limit = 3, now = new Date()): Promise<PublicPostSummaryDTO[]> {
  if (!Types.ObjectId.isValid(postId)) return [];
  const source = await Posts()
    .findOne({ _id: postId, ...publicPostFilter(now) }, { "live.categoryId": 1, "live.tagIds": 1 })
    .lean<{ live: Pick<LiveDoc, "categoryId" | "tagIds"> }>();
  if (!source) return [];
  const or: Record<string, unknown>[] = [];
  if (source.live.tagIds.length > 0) or.push({ "live.tagIds": { $in: source.live.tagIds } });
  if (source.live.categoryId) or.push({ "live.categoryId": source.live.categoryId });
  if (or.length === 0) return [];
  const candidates = await Posts()
    .find(
      { ...publicPostFilter(now), "live.visibility": "public", _id: { $ne: new Types.ObjectId(postId) }, $or: or },
      SUMMARY_PROJECTION,
    )
    .sort({ "live.publishedAt": -1 })
    .limit(30)
    .lean<PublicDoc[]>();
  const tagSet = new Set(source.live.tagIds.map(String));
  const score = (d: PublicDoc) =>
    d.live.tagIds.filter((t) => tagSet.has(t.toString())).length * 2 +
    (source.live.categoryId && d.live.categoryId?.toString() === source.live.categoryId.toString() ? 1 : 0);
  const ranked = candidates
    .map((d, i) => ({ d, i, s: score(d) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .slice(0, limit)
    .map((x) => x.d);
  return toSummaries(ranked);
}

/** The listed post published just before and just after this one (same category when it has one). */
export async function getAdjacentPosts(
  postId: string,
  now = new Date(),
): Promise<{ previous: PublicPostSummaryDTO | null; next: PublicPostSummaryDTO | null }> {
  if (!Types.ObjectId.isValid(postId)) return { previous: null, next: null };
  const source = await Posts()
    .findOne({ _id: postId, ...publicPostFilter(now) }, { "live.categoryId": 1, "live.publishedAt": 1 })
    .lean<{ live: Pick<LiveDoc, "categoryId" | "publishedAt"> }>();
  if (!source) return { previous: null, next: null };
  const scope: Record<string, unknown> = { ...publicPostFilter(now), "live.visibility": "public" };
  if (source.live.categoryId) scope["live.categoryId"] = source.live.categoryId;
  const at = source.live.publishedAt;
  const [older, newer] = await Promise.all([
    Posts()
      .findOne({ ...scope, "live.publishedAt": { $lte: now, $lt: at } }, SUMMARY_PROJECTION)
      .sort({ "live.publishedAt": -1 })
      .lean<PublicDoc>(),
    Posts()
      .findOne({ ...scope, "live.publishedAt": { $lte: now, $gt: at } }, SUMMARY_PROJECTION)
      .sort({ "live.publishedAt": 1 })
      .lean<PublicDoc>(),
  ]);
  const [previous, next] = await Promise.all([older ? toSummaries([older]) : [], newer ? toSummaries([newer]) : []]);
  return { previous: previous[0] ?? null, next: next[0] ?? null };
}

/** Number of listed public posts per category (direct assignment), for category menus. */
export async function getPublicCategoryCounts(now = new Date()): Promise<Map<string, number>> {
  const rows = await Posts().aggregate<{ _id: Types.ObjectId; n: number }>([
    { $match: { ...publicPostFilter(now), "live.visibility": "public", "live.categoryId": { $ne: null } } },
    { $group: { _id: "$live.categoryId", n: { $sum: 1 } } },
  ]);
  return new Map(rows.map((r) => [r._id.toString(), r.n]));
}

/** Authors with at least one listed public post, most posts first. */
export async function getPublicAuthorCounts(now = new Date()): Promise<Map<string, number>> {
  const rows = await Posts().aggregate<{ _id: Types.ObjectId; n: number }>([
    { $match: { ...publicPostFilter(now), "live.visibility": "public" } },
    { $group: { _id: "$authorId", n: { $sum: 1 } } },
    { $sort: { n: -1 } },
  ]);
  return new Map(rows.map((r) => [r._id.toString(), r.n]));
}

export interface PublicPostRef {
  id: string;
  title: string;
  path: string;
  /** User who owns the post (for notifications); never sent to readers. */
  ownerUserId: string | null;
}

/** Minimal facts about public posts, for engagement features that must only act on visible posts. */
export async function getPublicPostRefs(ids: string[], now = new Date()): Promise<Map<string, PublicPostRef>> {
  const valid = [...new Set(ids)].filter((id) => Types.ObjectId.isValid(id));
  if (valid.length === 0) return new Map();
  const docs = await Posts()
    .find({ ...publicPostFilter(now), _id: { $in: valid } }, { authorId: 1, "live.title": 1, "live.slug": 1 })
    .lean<{ _id: Types.ObjectId; authorId: Types.ObjectId; live: { title: string; slug: string } }[]>();
  const authors = await getAuthorsByIds(docs.map((d) => d.authorId.toString()));
  return new Map(
    docs.map((d) => [
      d._id.toString(),
      {
        id: d._id.toString(),
        title: d.live.title,
        path: contentPath(d.live.slug),
        ownerUserId: authors.get(d.authorId.toString())?.userId ?? null,
      },
    ]),
  );
}

/** Public summaries of the given posts in the order of `ids` (posts no longer public are skipped). */
export async function listPublicPostsByIds(ids: string[], now = new Date()): Promise<PublicPostSummaryDTO[]> {
  const valid = ids.filter((id) => Types.ObjectId.isValid(id));
  if (valid.length === 0) return [];
  const docs = await Posts()
    .find({ ...publicPostFilter(now), _id: { $in: valid } }, SUMMARY_PROJECTION)
    .lean<PublicDoc[]>();
  const summaries = await toSummaries(docs);
  const byId = new Map(summaries.map((s) => [s.id, s]));
  return valid.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []));
}

/** Ids and titles of public posts, newest first (choosing posts for homepage sections). */
export async function listPublicPostOptions(limit = 500, now = new Date()): Promise<{ id: string; title: string }[]> {
  const docs = await Posts()
    .find(publicPostFilter(now), { "live.title": 1 })
    .sort({ "live.publishedAt": -1, _id: -1 })
    .limit(Math.min(Math.max(limit, 1), 1000))
    .lean<{ _id: Types.ObjectId; live: { title: string } }[]>();
  return docs.map((d) => ({ id: d._id.toString(), title: d.live.title }));
}

export interface PostAnalyticsRef {
  id: string;
  authorId: string;
  categoryId: string | null;
}

/** Attribution ids for analytics events: by public slug (page views) or by id (server events). */
export async function getPostAnalyticsRef(
  by: { slug: string } | { id: string },
  now = new Date(),
): Promise<PostAnalyticsRef | null> {
  const filter =
    "slug" in by
      ? slugSchema.safeParse(by.slug).success
        ? { ...publicPostFilter(now), "live.slug": by.slug }
        : null
      : Types.ObjectId.isValid(by.id)
        ? { ...publicPostFilter(now), _id: by.id }
        : null;
  if (!filter) return null;
  const doc = await Posts()
    .findOne(filter, { authorId: 1, "live.categoryId": 1 })
    .lean<{ _id: Types.ObjectId; authorId: Types.ObjectId; live: { categoryId?: Types.ObjectId | null } }>();
  return doc
    ? { id: doc._id.toString(), authorId: doc.authorId.toString(), categoryId: doc.live.categoryId?.toString() ?? null }
    : null;
}
