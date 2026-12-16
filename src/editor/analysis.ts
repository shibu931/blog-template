import { deriveContent, type BlockNode, type PostDocument } from "./document";

/** Pure content checks shown in the editor's checks panel (client-safe, no I/O). */

export type CheckLevel = "ok" | "warn" | "error";
export interface Check {
  id: string;
  level: CheckLevel;
  message: string;
}

export interface AnalysisInput {
  doc: PostDocument;
  title: string;
  excerpt: string;
  seo: { title: string; description: string; focusKeyword: string };
  hasCategory: boolean;
  tagCount: number;
}

export interface Analysis {
  wordCount: number;
  readingTimeMin: number;
  checks: Check[];
}

export const SEO_TITLE_RANGE = { min: 30, max: 60 } as const;
export const SEO_DESCRIPTION_RANGE = { min: 70, max: 160 } as const;

/** Heading levels in document order (nested blocks included). */
function headingLevels(blocks: BlockNode[], out: number[] = []): number[] {
  for (const b of blocks) {
    if (b.type === "heading") out.push(b.attrs.level);
    else if (b.type === "blockquote" || b.type === "callout") headingLevels(b.content, out);
  }
  return out;
}

export function analyzeDocument(input: AnalysisInput): Analysis {
  const derived = deriveContent(input.doc);
  const checks: Check[] = [];
  const add = (id: string, level: CheckLevel, message: string) => checks.push({ id, level, message });

  if (derived.wordCount === 0) add("empty", "error", "The post has no text yet.");
  else if (derived.wordCount < 300)
    add("length", "warn", `Short post (${derived.wordCount} words). Aim for 300 or more.`);
  else add("length", "ok", `${derived.wordCount.toLocaleString("en-US")} words · ${derived.readingTimeMin} min read.`);

  const levels = headingLevels(input.doc.content);
  const skip = levels.some((l, i) => i > 0 && l - levels[i - 1]! > 1) || (levels[0] !== undefined && levels[0] > 2);
  if (derived.wordCount >= 300 && levels.length === 0) add("headings", "warn", "Add headings to break up a long post.");
  else if (skip) add("heading-order", "warn", "Heading levels skip a step (for example H2 straight to H4).");
  else if (levels.length > 0) add("headings", "ok", "Heading structure looks fine.");

  if (!input.excerpt.trim())
    add("excerpt", "warn", "No excerpt. Readers and search results will see the start of the post.");
  else add("excerpt", "ok", "Excerpt set.");

  if (!input.hasCategory) add("category", "warn", "Choose a category.");
  if (input.tagCount === 0) add("tags", "warn", "Add at least one tag.");

  const t = (input.seo.title || input.title).trim().length;
  if (t === 0) add("seo-title", "error", "There is no title for search results.");
  else if (t < SEO_TITLE_RANGE.min || t > SEO_TITLE_RANGE.max) {
    add(
      "seo-title",
      "warn",
      `Search title is ${t} characters; ${SEO_TITLE_RANGE.min}–${SEO_TITLE_RANGE.max} fits best.`,
    );
  } else add("seo-title", "ok", "Search title length is good.");

  const d = (input.seo.description || input.excerpt).trim().length;
  if (d === 0) add("seo-description", "warn", "Add a search description.");
  else if (d < SEO_DESCRIPTION_RANGE.min || d > SEO_DESCRIPTION_RANGE.max) {
    add(
      "seo-description",
      "warn",
      `Search description is ${d} characters; ${SEO_DESCRIPTION_RANGE.min}–${SEO_DESCRIPTION_RANGE.max} fits best.`,
    );
  } else add("seo-description", "ok", "Search description length is good.");

  const kw = input.seo.focusKeyword.trim().toLowerCase();
  if (kw) {
    const inTitle = (input.seo.title || input.title).toLowerCase().includes(kw);
    const inBody = derived.text.toLowerCase().includes(kw);
    if (!inTitle) add("kw-title", "warn", "The focus keyword isn't in the title.");
    if (!inBody) add("kw-body", "warn", "The focus keyword never appears in the body.");
    if (inTitle && inBody) add("kw", "ok", "The focus keyword appears in the title and body.");
  }

  if (derived.wordCount >= 300 && derived.linkCount === 0)
    add("links", "warn", "No links. Consider linking to sources or related posts.");

  return { wordCount: derived.wordCount, readingTimeMin: derived.readingTimeMin, checks };
}
