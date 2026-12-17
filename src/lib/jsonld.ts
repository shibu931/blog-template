import { absoluteUrl } from "./seo";

/**
 * schema.org JSON-LD builders (Phase 11). Pure: pages pass already-loaded public data, so
 * nothing private can reach structured data. Output is plain objects; `serializeJsonLd`
 * makes them safe to embed in a <script> tag.
 */

type Json = Record<string, unknown>;

export interface OrgIdentity {
  name: string;
  description: string;
  sameAs: string[];
}

export function organizationJsonLd(org: OrgIdentity, baseUrl: string): Json {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: org.name,
    url: absoluteUrl(baseUrl, "/"),
    ...(org.description ? { description: org.description } : {}),
    ...(org.sameAs.length > 0 ? { sameAs: org.sameAs } : {}),
  };
}

export function websiteJsonLd(org: OrgIdentity, baseUrl: string): Json {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: org.name,
    url: absoluteUrl(baseUrl, "/"),
    potentialAction: {
      "@type": "SearchAction",
      target: { "@type": "EntryPoint", urlTemplate: `${absoluteUrl(baseUrl, "/search")}?q={search_term_string}` },
      "query-input": "required name=search_term_string",
    },
  };
}

export function personJsonLd(author: { name: string; slug: string; bio?: string }, baseUrl: string): Json {
  return {
    "@context": "https://schema.org",
    "@type": "Person",
    name: author.name,
    url: absoluteUrl(baseUrl, `/author/${author.slug}`),
    ...(author.bio ? { description: author.bio } : {}),
  };
}

export function breadcrumbJsonLd(trail: { name: string; path: string }[], baseUrl: string): Json {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: trail.map((item, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: item.name,
      item: absoluteUrl(baseUrl, item.path),
    })),
  };
}

export interface ArticleLd {
  path: string;
  title: string;
  description: string;
  author: { name: string; slug: string } | null;
  tags: { name: string }[];
  featuredImage: { id: string; width: number; height: number } | null;
  wordCount: number;
  publishedAt: string;
  updatedAt: string;
  /** Members-only articles are marked as not free so crawlers do not treat the paywall as cloaking. */
  membersOnly: boolean;
}

export function articleJsonLd(post: ArticleLd, org: OrgIdentity, baseUrl: string): Json {
  const url = absoluteUrl(baseUrl, post.path);
  return {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    mainEntityOfPage: { "@type": "WebPage", "@id": url },
    headline: post.title.slice(0, 110),
    ...(post.description ? { description: post.description } : {}),
    datePublished: post.publishedAt,
    dateModified: post.updatedAt,
    ...(post.wordCount > 0 ? { wordCount: post.wordCount } : {}),
    ...(post.tags.length > 0 ? { keywords: post.tags.map((t) => t.name).join(", ") } : {}),
    ...(post.featuredImage ? { image: [absoluteUrl(baseUrl, `/media/${post.featuredImage.id}/1920`)] } : {}),
    ...(post.author
      ? {
          author: {
            "@type": "Person",
            name: post.author.name,
            url: absoluteUrl(baseUrl, `/author/${post.author.slug}`),
          },
        }
      : {}),
    publisher: { "@type": "Organization", name: org.name, url: absoluteUrl(baseUrl, "/") },
    ...(post.membersOnly ? { isAccessibleForFree: false } : {}),
  };
}

export interface FaqItem {
  question: string;
  answer: string;
}

/** Only genuine question/answer pairs; returns null when there are none. */
export function faqJsonLd(items: FaqItem[]): Json | null {
  const valid = items.filter((i) => i.question.trim() && i.answer.trim());
  if (valid.length === 0) return null;
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: valid.map((i) => ({
      "@type": "Question",
      name: i.question.trim(),
      acceptedAnswer: { "@type": "Answer", text: i.answer.trim() },
    })),
  };
}

/** JSON for an inline <script type="application/ld+json">: "<", U+2028/9 cannot end the tag or the string. */
export function serializeJsonLd(data: Json | Json[]): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(new RegExp("\\u2028", "g"), "\\u2028")
    .replace(new RegExp("\\u2029", "g"), "\\u2029");
}
