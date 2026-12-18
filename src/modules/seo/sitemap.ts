import "server-only";
import { env } from "@/env";
import { getPublicAuthorsByIds } from "@/modules/authors";
import { flattenTree, getCategoryTree } from "@/modules/categories";
import { listSitemapPages } from "@/modules/pages";
import { countSitemapPosts, getPublicAuthorCounts, getPublicCategoryCounts, listSitemapPosts } from "@/modules/posts";
import { absoluteUrl } from "@/lib/seo";
import { buildSitemapIndexXml, buildSitemapXml, chunkCount, SITEMAP_CHUNK, type SitemapEntry } from "@/lib/sitemap";

/**
 * Sitemap data (Phase 11). Chunk 0: the home page, the article index, categories and authors
 * that have public posts. Chunks 1..n: public articles (newest first). Only crawlable pages
 * appear: public visibility, not noindex, and the same public-post rule as the site itself.
 */

export async function sitemapIndexXml(): Promise<string> {
  const base = env().APP_URL;
  const chunks = chunkCount(await countSitemapPosts());
  return buildSitemapIndexXml(
    Array.from({ length: chunks }, (_, i) => ({ url: absoluteUrl(base, `/sitemaps/${i}.xml`) })),
  );
}

/** XML for one chunk, or null when the chunk number is out of range. */
export async function sitemapChunkXml(chunk: number): Promise<string | null> {
  if (!Number.isInteger(chunk) || chunk < 0) return null;
  const base = env().APP_URL;
  if (chunk === 0) return buildSitemapXml(await siteEntries(base));
  const total = await countSitemapPosts();
  if (chunk >= chunkCount(total)) return null;
  const posts = await listSitemapPosts((chunk - 1) * SITEMAP_CHUNK, SITEMAP_CHUNK);
  return buildSitemapXml(
    posts.map((p) => ({
      url: absoluteUrl(base, p.path),
      lastModified: p.updatedAt,
      changeFrequency: "monthly",
      priority: 0.8,
    })),
  );
}

async function siteEntries(base: string): Promise<SitemapEntry[]> {
  const [tree, categoryCounts, authorCounts, pages] = await Promise.all([
    getCategoryTree(),
    getPublicCategoryCounts(),
    getPublicAuthorCounts(),
    listSitemapPages(),
  ]);
  const categories = flattenTree(tree);
  const withPosts = categories.filter((c) => (categoryCounts.get(c.id) ?? 0) > 0);
  const paths = new Set(withPosts.map((c) => c.path));
  // A parent is listed when any descendant has posts (its page lists subcategory posts too).
  const visible = categories.filter(
    (c) => c.visibility === "public" && [...paths].some((p) => p === c.path || p.startsWith(`${c.path}/`)),
  );
  const authors = await getPublicAuthorsByIds([...authorCounts.keys()]);
  return [
    { url: absoluteUrl(base, "/"), changeFrequency: "daily", priority: 1 },
    { url: absoluteUrl(base, "/content"), changeFrequency: "daily", priority: 0.9 },
    ...pages.map((p): SitemapEntry => ({
      url: absoluteUrl(base, p.path),
      lastModified: p.updatedAt,
      changeFrequency: "monthly",
      priority: 0.5,
    })),
    ...visible.map((c): SitemapEntry => ({
      url: absoluteUrl(base, `/category/${c.path}`),
      changeFrequency: "weekly",
      priority: 0.6,
    })),
    ...[...authors.values()].map((a): SitemapEntry => ({
      url: absoluteUrl(base, `/author/${a.slug}`),
      changeFrequency: "weekly",
      priority: 0.5,
    })),
  ];
}
