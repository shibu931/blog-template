/**
 * SEO health rules (Phase 11). Pure: facts in, issues out. Each issue has a stable code, a
 * severity and a plain-language fix, so the report is explainable and testable.
 */
export type IssueSeverity = "error" | "warning" | "info";

export interface HealthIssue {
  code: string;
  severity: IssueSeverity;
  message: string;
}

export interface HealthFacts {
  title: string;
  excerpt: string;
  seoTitle: string;
  seoDescription: string;
  noindex: boolean;
  visibility: "public" | "unlisted" | "members";
  wordCount: number;
  hasFeaturedImage: boolean;
  featuredAlt: boolean;
  internalLinks: number;
  inboundLinks: number;
  brokenLinks: number;
  /** Other live posts sharing the same effective title. */
  duplicateTitleCount: number;
}

export const TITLE_MAX = 60;
export const DESCRIPTION_MIN = 70;
export const DESCRIPTION_MAX = 160;
export const THIN_WORDS = 300;

export function evaluateHealth(f: HealthFacts): HealthIssue[] {
  const issues: HealthIssue[] = [];
  const add = (code: string, severity: IssueSeverity, message: string) => issues.push({ code, severity, message });
  const title = f.seoTitle || f.title;
  const description = f.seoDescription || f.excerpt;

  if (f.noindex) add("noindex", "warning", "Marked noindex, so search engines will not list it.");
  if (f.visibility !== "public")
    add("not-public", "info", "Not publicly listed, so it is excluded from the sitemap and noindexed.");
  if (!description.trim())
    add("no-description", "error", "No meta description or excerpt; search engines will pick a random snippet.");
  else if (description.length < DESCRIPTION_MIN)
    add(
      "short-description",
      "warning",
      `Description is ${description.length} characters; aim for ${DESCRIPTION_MIN}–${DESCRIPTION_MAX}.`,
    );
  else if (description.length > DESCRIPTION_MAX)
    add(
      "long-description",
      "warning",
      `Description is ${description.length} characters and will be cut off after ${DESCRIPTION_MAX}.`,
    );
  if (title.length > TITLE_MAX)
    add("long-title", "warning", `Title is ${title.length} characters and may be cut off after ${TITLE_MAX}.`);
  if (f.duplicateTitleCount > 0)
    add("duplicate-title", "warning", "Another article has the same title; give each page its own.");
  if (f.wordCount < THIN_WORDS) add("thin-content", "warning", `Only ${f.wordCount} words; short pages rarely rank.`);
  if (!f.hasFeaturedImage) add("no-image", "info", "No featured image, so shares show a plain card.");
  else if (!f.featuredAlt) add("image-no-alt", "warning", "The featured image has no alt text.");
  if (f.internalLinks === 0) add("no-internal-links", "info", "Links to no other article on this site.");
  if (f.inboundLinks === 0)
    add("orphan", "warning", "No other article links here, so it is hard for crawlers to discover.");
  if (f.brokenLinks > 0)
    add("broken-links", "error", `${f.brokenLinks} broken link${f.brokenLinks === 1 ? "" : "s"} in the body.`);
  return issues;
}

/** 0–100: errors cost 20, warnings 8, info 2 (floored at 0). */
export function healthScore(issues: HealthIssue[]): number {
  const cost = issues.reduce((n, i) => n + (i.severity === "error" ? 20 : i.severity === "warning" ? 8 : 2), 0);
  return Math.max(0, 100 - cost);
}

/** Internal path of a link inside this site, or null for external/non-navigational hrefs. */
export function internalPath(href: string, baseUrl: string): string | null {
  const h = href.trim();
  if (!h || h.startsWith("#") || /^(mailto|tel|sms|javascript):/i.test(h)) return null;
  if (h.startsWith("//")) return null;
  if (h.startsWith("/")) return h.split(/[?#]/)[0]!.replace(/\/+$/, "") || "/";
  try {
    const u = new URL(h);
    const base = new URL(baseUrl);
    if ((u.protocol === "http:" || u.protocol === "https:") && u.host === base.host) {
      return u.pathname.replace(/\/+$/, "") || "/";
    }
  } catch {
    return null;
  }
  return null;
}

/** Suggests posts to link to, ranked by shared tags/category and title-word overlap. */
export interface SuggestionCandidate {
  id: string;
  title: string;
  path: string;
  categoryId: string | null;
  tagIds: string[];
}

const STOP = new Set([
  "the",
  "and",
  "for",
  "with",
  "that",
  "this",
  "from",
  "your",
  "are",
  "you",
  "how",
  "what",
  "why",
  "about",
  "into",
  "have",
  "will",
  "can",
]);
const words = (s: string) =>
  new Set(
    s
      .toLowerCase()
      .match(/[a-z0-9]{3,}/g)
      ?.filter((w) => !STOP.has(w)) ?? [],
  );

export function rankLinkSuggestions(
  source: SuggestionCandidate & { alreadyLinked: Set<string> },
  candidates: SuggestionCandidate[],
  limit = 5,
): { id: string; title: string; path: string; score: number }[] {
  const sw = words(source.title);
  return candidates
    .filter((c) => c.id !== source.id && !source.alreadyLinked.has(c.path))
    .map((c) => {
      const tagOverlap = c.tagIds.filter((t) => source.tagIds.includes(t)).length;
      const sameCategory = c.categoryId !== null && c.categoryId === source.categoryId ? 1 : 0;
      const wordOverlap = [...words(c.title)].filter((w) => sw.has(w)).length;
      return { id: c.id, title: c.title, path: c.path, score: tagOverlap * 3 + sameCategory * 2 + wordOverlap };
    })
    .filter((c) => c.score > 0)
    .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title))
    .slice(0, limit);
}
