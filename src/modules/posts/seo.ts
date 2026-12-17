import "server-only";
import type { Types } from "mongoose";
import { getMediaByIds } from "@/modules/media";
import { Posts } from "./model";
import { publicPostFilter } from "./public";
import { contentPath } from "./service";

/**
 * Read models for SEO tooling (Phase 11). Public-visibility rules come from
 * `publicPostFilter`; nothing here reads working copies.
 */

/** Crawlable posts: public copy, public visibility, not marked noindex. */
function crawlableFilter(now: Date): Record<string, unknown> {
  return { ...publicPostFilter(now), "live.visibility": "public", "live.seo.noindex": { $ne: true } };
}

export async function countSitemapPosts(now = new Date()): Promise<number> {
  return Posts().countDocuments(crawlableFilter(now));
}

export interface SitemapPostRef {
  path: string;
  updatedAt: Date;
}

export async function listSitemapPosts(skip: number, limit: number, now = new Date()): Promise<SitemapPostRef[]> {
  const docs = await Posts()
    .find(crawlableFilter(now), { "live.slug": 1, "live.updatedAt": 1 })
    .sort({ "live.publishedAt": -1, _id: -1 })
    .skip(skip)
    .limit(limit)
    .lean<{ live: { slug: string; updatedAt: Date } }[]>();
  return docs.map((d) => ({ path: contentPath(d.live.slug), updatedAt: d.live.updatedAt }));
}

export interface SeoPostFacts {
  id: string;
  title: string;
  path: string;
  excerpt: string;
  seoTitle: string;
  seoDescription: string;
  noindex: boolean;
  visibility: "public" | "unlisted" | "members";
  wordCount: number;
  categoryId: string | null;
  tagIds: string[];
  /** Hrefs of links in the body. */
  hrefs: string[];
  hasFeaturedImage: boolean;
  /** Featured image has alt text (true when there is no image). */
  featuredAlt: boolean;
  publishedAt: Date;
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

type SeoDoc = {
  _id: Types.ObjectId;
  live: {
    slug: string;
    title: string;
    excerpt: string;
    content: { doc: unknown };
    derived?: { wordCount?: number };
    seo?: { title?: string; description?: string; noindex?: boolean };
    categoryId: Types.ObjectId | null;
    tagIds: Types.ObjectId[];
    visibility: "public" | "unlisted" | "members";
    featuredMediaId: Types.ObjectId | null;
    publishedAt: Date;
    updatedAt: Date;
  };
};

/**
 * Facts about live posts for the SEO health report and the link checker. Bounded: the
 * newest `limit` posts (default 2000).
 */
export async function listLivePostsForSeo(limit = 2000, now = new Date()): Promise<SeoPostFacts[]> {
  const docs = await Posts()
    .find(publicPostFilter(now), { live: 1 })
    .sort({ "live.publishedAt": -1, _id: -1 })
    .limit(limit)
    .lean<SeoDoc[]>();
  const media = await getMediaByIds(
    docs.flatMap((d) => (d.live.featuredMediaId ? [d.live.featuredMediaId.toString()] : [])),
  );
  return docs.map((d) => {
    const hrefs: string[] = [];
    collectHrefs(d.live.content.doc, hrefs);
    const cover = d.live.featuredMediaId ? media.get(d.live.featuredMediaId.toString()) : undefined;
    return {
      id: d._id.toString(),
      title: d.live.title,
      path: contentPath(d.live.slug),
      excerpt: d.live.excerpt,
      seoTitle: d.live.seo?.title ?? "",
      seoDescription: d.live.seo?.description ?? "",
      noindex: d.live.seo?.noindex === true,
      visibility: d.live.visibility,
      wordCount: d.live.derived?.wordCount ?? 0,
      categoryId: d.live.categoryId?.toString() ?? null,
      tagIds: d.live.tagIds.map((t) => t.toString()),
      hrefs,
      hasFeaturedImage: !!cover,
      featuredAlt: cover ? cover.alt.trim().length > 0 : true,
      publishedAt: d.live.publishedAt,
      updatedAt: d.live.updatedAt,
    };
  });
}

/** Whether `/content/<slug>` currently resolves to a public post (link checker). */
export async function livePostSlugs(slugs: string[], now = new Date()): Promise<Set<string>> {
  if (slugs.length === 0) return new Set();
  const docs = await Posts()
    .find({ ...publicPostFilter(now), "live.slug": { $in: slugs } }, { "live.slug": 1 })
    .lean<{ live: { slug: string } }[]>();
  return new Set(docs.map((d) => d.live.slug));
}
