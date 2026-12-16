import "server-only";
import { Types } from "mongoose";
import { slugSchema } from "@/lib/slug";
import { getAuthorsByIds } from "@/modules/authors";
import { categorySubtreeIds, getCategoriesByIds } from "@/modules/categories";
import { findRedirect } from "@/modules/redirects";
import { getTagsByIds } from "@/modules/tags";
import { Posts } from "./model";
import { contentPath, type LiveDoc, type PostDoc } from "./service";
import type { PublicPostDTO } from "./shared";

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

type PublicDoc = Pick<PostDoc, "_id" | "authorId"> & { live: LiveDoc };

async function toPublicDTOs(docs: PublicDoc[]): Promise<PublicPostDTO[]> {
  const [authors, categories, tags] = await Promise.all([
    getAuthorsByIds(docs.map((d) => d.authorId.toString())),
    getCategoriesByIds(docs.flatMap((d) => (d.live.categoryId ? [d.live.categoryId.toString()] : []))),
    getTagsByIds(docs.flatMap((d) => d.live.tagIds.map(String))),
  ]);
  return docs.map((d) => {
    const live = d.live;
    const author = authors.get(d.authorId.toString());
    const category = live.categoryId ? categories.get(live.categoryId.toString()) : undefined;
    return {
      id: d._id.toString(),
      slug: live.slug,
      path: contentPath(live.slug),
      title: live.title,
      subtitle: live.subtitle,
      excerpt: live.excerpt,
      doc: live.content.doc,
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
export async function listPublicPosts(query: PublicListQuery = {}, now = new Date()): Promise<PublicPostDTO[]> {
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
    .find(filter, { authorId: 1, live: 1 })
    .sort({ "live.publishedAt": -1, _id: -1 })
    .limit(Math.min(Math.max(query.limit ?? 20, 1), 50))
    .lean<PublicDoc[]>();
  return toPublicDTOs(docs);
}
