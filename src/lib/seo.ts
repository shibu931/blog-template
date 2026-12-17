import type { Metadata } from "next";

/**
 * Metadata builders for public pages (spec test 10). Pure: pages pass already-loaded data.
 * Rules:
 *  - title: the SEO title when set, else the post title; the site name is appended by the
 *    root title template;
 *  - description: SEO description, else excerpt, else the first 160 characters of the subtitle;
 *  - canonical: an explicit canonical URL, else the page's own absolute URL;
 *  - noindex: the post's own flag, or any non-public visibility (members-only, unlisted),
 *    and always for search results and empty listings;
 *  - Open Graph/Twitter: article type with publication/modification times, author and tags.
 */

export interface SiteIdentity {
  name: string;
  description: string;
}

export function absoluteUrl(baseUrl: string, path: string): string {
  return `${baseUrl.replace(/\/+$/, "")}${path.startsWith("/") ? path : `/${path}`}`;
}

const clip = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`);

export interface ArticleMeta {
  path: string;
  title: string;
  subtitle: string;
  excerpt: string;
  seo: { title: string; description: string; canonicalUrl: string; noindex: boolean };
  visibility: "public" | "unlisted" | "members";
  author: { name: string } | null;
  tags: { name: string }[];
  featuredImage?: { id: string; width: number; height: number } | null;
  publishedAt: string;
  updatedAt: string;
}

export function articleMetadata(post: ArticleMeta, site: SiteIdentity, baseUrl: string): Metadata {
  const title = post.seo.title || post.title;
  const description = clip(post.seo.description || post.excerpt || post.subtitle || site.description, 160) || undefined;
  const url = absoluteUrl(baseUrl, post.path);
  const noindex = post.seo.noindex || post.visibility !== "public";
  return {
    title,
    description,
    alternates: { canonical: post.seo.canonicalUrl || url },
    robots: noindex ? { index: false, follow: true } : undefined,
    openGraph: {
      type: "article",
      url,
      siteName: site.name,
      title,
      description,
      publishedTime: post.publishedAt,
      modifiedTime: post.updatedAt,
      authors: post.author ? [post.author.name] : undefined,
      tags: post.tags.map((t) => t.name),
      images: post.featuredImage
        ? [
            {
              url: absoluteUrl(baseUrl, `/media/${post.featuredImage.id}/1920`),
              width: post.featuredImage.width,
              height: post.featuredImage.height,
            },
          ]
        : undefined,
    },
    twitter: { card: post.featuredImage ? "summary_large_image" : "summary", title, description },
  };
}

export function listingMetadata(
  input: { title: string; description?: string; path: string; noindex?: boolean },
  site: SiteIdentity,
  baseUrl: string,
): Metadata {
  const description = clip(input.description || site.description, 160) || undefined;
  const url = absoluteUrl(baseUrl, input.path);
  return {
    title: input.title,
    description,
    alternates: { canonical: url },
    robots: input.noindex ? { index: false, follow: true } : undefined,
    openGraph: { type: "website", url, siteName: site.name, title: input.title, description },
  };
}

export const notFoundMetadata: Metadata = { title: "Not found", robots: { index: false, follow: false } };
