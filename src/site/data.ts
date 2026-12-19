import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { getPublicAuthorBySlug, getPublicAuthorsByIds, type PublicAuthorDTO } from "@/modules/authors";
import { flattenTree, getCategoryByPath, getCategoryTree } from "@/modules/categories";
import {
  getAdjacentPosts,
  getPublicAuthorCounts,
  getPublicCategoryCounts,
  getPublicPostBySlug,
  getRelatedPosts,
  listPublicPosts,
  listPublicPostsByIds,
  searchPublicPosts,
  type PublicPostDTO,
  type PublicPostLookup,
  type PublicPostSummaryDTO,
} from "@/modules/posts";
import { getPublicPage, type PublicPageDTO } from "@/modules/pages";
import { getTagBySlug } from "@/modules/tags";
import { getPublishedTheme, type ThemeConfig } from "@/modules/themes";

/**
 * Cached reads for the public site. Every function is cached by its arguments and tagged,
 * so actions can expire exactly what they changed (`updateTag`):
 *   theme      — published theme
 *   posts      — anything derived from public post copies
 *   taxonomy   — categories and tags
 *   authors    — author profiles and follower counts
 *   pages      — published stand-alone pages
 *
 * `minute` (whole minutes since the epoch, from the caller) is part of every key that
 * depends on the current time, so a scheduled post becomes visible within a minute (at most 60s early) of its
 * publication time even if nothing else invalidates the cache. Callers read the clock
 * after `await connection()`.
 */

/** End of the given minute: a post published at 12:00:30 is visible to requests made at 12:00:40. */
const at = (minute: number) => new Date((minute + 1) * 60_000 - 1);
export const currentMinute = () => Math.floor(Date.now() / 60_000);

export async function loadTheme(): Promise<ThemeConfig> {
  "use cache";
  cacheTag("theme");
  cacheLife("hours");
  return getPublishedTheme();
}

export async function loadLatestPosts(
  limit: number,
  categoryId: string | null,
  minute: number,
): Promise<PublicPostSummaryDTO[]> {
  "use cache";
  cacheTag("posts", "taxonomy", "authors");
  cacheLife("hours");
  return listPublicPosts({ limit, categoryId: categoryId ?? undefined }, at(minute));
}

export interface CategoryLink {
  name: string;
  path: string;
  count: number;
}

/** Visible categories that have listed posts, most posts first. */
export async function loadCategoryLinks(limit: number, minute: number): Promise<CategoryLink[]> {
  "use cache";
  cacheTag("posts", "taxonomy");
  cacheLife("hours");
  const [tree, counts] = await Promise.all([getCategoryTree(), getPublicCategoryCounts(at(minute))]);
  return flattenTree(tree)
    .filter((c) => c.visibility === "public" && (counts.get(c.id) ?? 0) > 0)
    .map((c) => ({ name: c.name, path: c.path, count: counts.get(c.id) ?? 0 }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, limit);
}

export interface CategoryTile extends CategoryLink {
  description: string;
}

/**
 * Category tiles: the chosen visible categories in the given order (empty choice: those with
 * most posts). Chosen categories without public posts are still shown; others are skipped.
 */
export async function loadCategoryTiles(ids: string[], limit: number, minute: number): Promise<CategoryTile[]> {
  "use cache";
  cacheTag("posts", "taxonomy");
  cacheLife("hours");
  const [tree, counts] = await Promise.all([getCategoryTree(), getPublicCategoryCounts(at(minute))]);
  const visible = flattenTree(tree).filter((c) => c.visibility === "public");
  const tile = (c: (typeof visible)[number]): CategoryTile => ({
    name: c.name,
    path: c.path,
    count: counts.get(c.id) ?? 0,
    description: c.description,
  });
  if (ids.length > 0) {
    const byId = new Map(visible.map((c) => [c.id, c]));
    return ids.flatMap((id) => (byId.has(id) ? [tile(byId.get(id)!)] : []));
  }
  return visible
    .filter((c) => (counts.get(c.id) ?? 0) > 0)
    .map(tile)
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, limit);
}

/** Chosen posts in the given order; posts that are not public (any more) are skipped. */
export async function loadPostsByIds(ids: string[], minute: number): Promise<PublicPostSummaryDTO[]> {
  "use cache";
  cacheTag("posts", "taxonomy", "authors");
  cacheLife("hours");
  return listPublicPostsByIds(ids, at(minute));
}

export async function loadFeaturedAuthors(
  limit: number,
  minute: number,
): Promise<(PublicAuthorDTO & { postCount: number })[]> {
  "use cache";
  cacheTag("posts", "authors");
  cacheLife("hours");
  const counts = await getPublicAuthorCounts(at(minute));
  const top = [...counts.entries()].slice(0, limit);
  const authors = await getPublicAuthorsByIds(top.map(([id]) => id));
  const countById = new Map(top);
  return authors.map((a) => ({ ...a, postCount: countById.get(a.id) ?? 0 }));
}

export interface ArticleData {
  lookup: PublicPostLookup;
  related: PublicPostSummaryDTO[];
  previous: PublicPostSummaryDTO | null;
  next: PublicPostSummaryDTO | null;
  author: PublicAuthorDTO | null;
}

export async function loadArticle(slug: string, minute: number): Promise<ArticleData> {
  "use cache";
  cacheTag("posts", "taxonomy", "authors", `post:${slug}`);
  cacheLife("hours");
  const now = at(minute);
  const lookup = await getPublicPostBySlug(slug, now);
  if (lookup.kind !== "post") return { lookup, related: [], previous: null, next: null, author: null };
  const post: PublicPostDTO = lookup.post;
  const [related, adjacent, author] = await Promise.all([
    getRelatedPosts(post.id, 3, now),
    getAdjacentPosts(post.id, now),
    post.author ? getPublicAuthorBySlug(post.author.slug) : null,
  ]);
  return { lookup, related, previous: adjacent.previous, next: adjacent.next, author };
}

export type ListingScope =
  | { kind: "all" }
  | { kind: "category"; path: string }
  | { kind: "tag"; slug: string }
  | { kind: "author"; slug: string };

export interface ListingData {
  title: string;
  description: string;
  /** Category breadcrumb or the like, names only. */
  trail: string[];
  author: PublicAuthorDTO | null;
  posts: PublicPostSummaryDTO[];
  /** Pass as `before` for the next page; null on the last page. */
  nextBefore: string | null;
}

/** A page of listed posts for a scope; null when the scope itself doesn't exist (or is hidden). */
export async function loadListing(
  scope: ListingScope,
  before: string | null,
  perPage: number,
  minute: number,
): Promise<ListingData | null> {
  "use cache";
  cacheTag("posts", "taxonomy", "authors");
  cacheLife("hours");
  const now = at(minute);
  let query: Parameters<typeof listPublicPosts>[0] = {};
  let title = "All posts";
  let description = "";
  let trail: string[] = [];
  let author: PublicAuthorDTO | null = null;

  if (scope.kind === "category") {
    const category = await getCategoryByPath(scope.path);
    if (!category || category.visibility !== "public") return null;
    query = { categoryId: category.id };
    title = category.name;
    description = category.description;
    trail = category.breadcrumb;
  } else if (scope.kind === "tag") {
    const tag = await getTagBySlug(scope.slug);
    if (!tag) return null;
    query = { tagId: tag.id };
    title = `#${tag.name}`;
    description = tag.description;
  } else if (scope.kind === "author") {
    author = await getPublicAuthorBySlug(scope.slug);
    if (!author) return null;
    query = { authorId: author.id };
    title = author.displayName;
    description = author.bio;
  }

  const rows = await listPublicPosts(
    { ...query, limit: perPage + 1, before: before ? new Date(before) : undefined },
    now,
  );
  const posts = rows.slice(0, perPage);
  const last = posts[posts.length - 1];
  return {
    title,
    description,
    trail,
    author,
    posts,
    nextBefore: rows.length > perPage && last ? last.publishedAt : null,
  };
}

export async function loadSearch(q: string, minute: number): Promise<PublicPostSummaryDTO[]> {
  "use cache";
  cacheTag("posts", "taxonomy", "authors");
  cacheLife("minutes");
  return searchPublicPosts(q, 20, at(minute));
}

/** The published page at `/slug` (pages module), or null. */
export async function loadPublicPage(slug: string): Promise<PublicPageDTO | null> {
  "use cache";
  cacheTag("pages", `page:${slug}`);
  cacheLife("hours");
  return getPublicPage(slug);
}
