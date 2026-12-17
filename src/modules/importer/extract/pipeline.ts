import { Readability } from "@mozilla/readability";
import type { ExtractionMethod, ExtractionMode, ExtractedMetadata, IntegrityWarning, PageKind } from "../shared";
import { blockText, elementToBlocks, LINE_BREAK, textToBlocks, wordCountOf, type Block, type Inline } from "./blocks";
import { classifyPage } from "./classify";
import { cleanDocument, maxDepth } from "./clean";
import { countWordsIn, parseDocument, safeSelectAll, textOf, type Doc } from "./dom";
import { extractMetadata, type MetadataProfile } from "./metadata";

/**
 * The extraction pipeline (pure: markup in, result out).
 *   1. classify the raw page (story, redirect, parked, ad-only, archive error, empty);
 *   2. read metadata from the raw page;
 *   3. clean page furniture;
 *   4. find the story with the requested method, or in `auto` mode: source profile →
 *      Readability → structured data (JSON-LD articleBody) → generic text-density scoring;
 *   5. score confidence and run integrity checks.
 * Nothing here rewrites story text (see blocks.ts).
 */

export interface ExtractProfile extends MetadataProfile {
  contentSelectors?: string[];
  removeSelectors?: string[];
}

export interface ExtractInput {
  html: string;
  httpStatus: number;
  originalUrl: string;
  mode: ExtractionMode;
  profile?: ExtractProfile;
  extractMetadata: boolean;
  detectMultipart: boolean;
  integrityChecks: boolean;
}

export interface ExtractResult {
  pageKind: PageKind;
  pageReason: string;
  redirectTo: string | null;
  method: ExtractionMethod | null;
  confidence: number;
  blocks: Block[];
  metadata: ExtractedMetadata;
  warnings: IntegrityWarning[];
  stats: { words: number; paragraphs: number; readingTimeMin: number };
  imagesSkipped: number;
}

const EMPTY_META: ExtractedMetadata = {
  title: null,
  subtitle: null,
  author: null,
  category: null,
  subcategory: null,
  tags: [],
  publishedAt: null,
  description: null,
  seriesTitle: null,
  partNumber: null,
  previousUrl: null,
  nextUrl: null,
  relatedUrls: [],
};

const BASE_CONFIDENCE: Record<ExtractionMethod, number> = {
  profile: 0.9,
  readability: 0.8,
  structured: 0.75,
  generic: 0.6,
  manual: 1,
};
const NAV_ONLY =
  /^([«<←»>→]\s*)?(next|previous|prev|back|continue|home|index|part \d+|chapter \d+|read more|more stories)(\s*(part|chapter|page|story))?\s*[»>→«<←]*$/i;

function fromProfile(doc: Doc, selectors: string[]): Block[] {
  const els = selectors.flatMap((s) => safeSelectAll(doc, s));
  // Keep document order, skip elements nested inside another match.
  const unique = els.filter((el, i) => els.indexOf(el) === i && !els.some((o) => o !== el && o.contains(el)));
  return unique.flatMap((el) => elementToBlocks(el));
}

function fromReadability(html: string): { blocks: Block[]; byline: string | null } {
  const doc = parseDocument(html);
  try {
    const article = new Readability(doc as never, { charThreshold: 200, keepClasses: false }).parse();
    if (!article?.content) return { blocks: [], byline: null };
    const frag = parseDocument(article.content);
    return { blocks: elementToBlocks(frag.body), byline: article.byline?.trim() || null };
  } catch {
    return { blocks: [], byline: null };
  }
}

function fromStructured(raw: Doc): Block[] {
  for (const el of safeSelectAll(raw, 'script[type="application/ld+json" i]')) {
    try {
      const data = JSON.parse(el.textContent ?? "") as unknown;
      const items = Array.isArray(data) ? data : [data];
      for (const item of items) {
        const body = (item as { articleBody?: unknown })?.articleBody;
        if (typeof body === "string" && countWordsIn(body) >= 50) return textToBlocks(body);
      }
    } catch {
      // ignore malformed JSON-LD
    }
  }
  return [];
}

/** The element with the most prose of its own (paragraph children and loose text), penalised by link density. */
function fromGeneric(doc: Doc): Block[] {
  const body = doc.body;
  if (!body) return [];
  let best: Element = body;
  let bestScore = -1;
  for (const el of [body, ...safeSelectAll(body, "article, main, section, div, td, center, font")]) {
    let own = 0;
    for (const child of [...el.childNodes]) {
      if (child.nodeType === 3) own += countWordsIn(child.textContent ?? "");
      else if (child.nodeType === 1) {
        const tag = (child as Element).tagName.toLowerCase();
        if (["p", "blockquote", "h2", "h3", "h4", "span", "font", "b", "i", "em", "strong"].includes(tag))
          own += countWordsIn(textOf(child));
      }
    }
    const total = countWordsIn(textOf(el)) || 1;
    const linkWords = safeSelectAll(el, "a").reduce((n, a) => n + countWordsIn(textOf(a)), 0);
    const score = own * (1 - Math.min(1, linkWords / total));
    if (score > bestScore) {
      bestScore = score;
      best = el;
    }
  }
  return elementToBlocks(best);
}

const wordSet = (blocks: Block[]) =>
  new Set(
    blocks.flatMap(
      (b) =>
        blockText(b)
          .toLowerCase()
          .match(/[\p{L}\p{N}]+/gu) ?? [],
    ),
  );
function overlap(a: Block[], b: Block[]): number {
  const A = wordSet(a);
  const B = wordSet(b);
  if (A.size === 0 || B.size === 0) return 0;
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  return inter / Math.min(A.size, B.size);
}

const BYLINE = /^(written\s+)?by[:\s]+(.{1,60})$/i;

/** Splits a block at its line breaks. */
function lines(block: Block): Inline[][] {
  const out: Inline[][] = [[]];
  for (const i of block.inlines) {
    if (i.text === LINE_BREAK) out.push([]);
    else out[out.length - 1]!.push(i);
  }
  return out;
}
const lineText = (l: Inline[]) =>
  l
    .map((i) => i.text)
    .join("")
    .trim();

/**
 * Drops the repeated title, a "by Author" line and pure navigation lines at the edges. Old
 * table layouts put title and byline in the story's first block, separated by <br>, so the
 * check works line by line. A byline found this way fills an empty author field (it is the
 * page's own statement, not a guess).
 */
function trimEdges(blocks: Block[], meta: ExtractedMetadata): Block[] {
  const out = [...blocks];
  const norm = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
  const title = meta.title ? norm(meta.title) : null;
  const isFurniture = (t: string) => {
    if (!t) return true;
    if (title && norm(t) === title) return true;
    if (NAV_ONLY.test(t)) return true;
    const by = t.match(BYLINE);
    if (by && (!meta.author || norm(by[2]!) === norm(meta.author))) {
      meta.author ??= by[2]!.trim();
      return true;
    }
    return false;
  };
  for (let pass = 0; pass < 4 && out.length > 0; pass++) {
    const first = out[0]!;
    if (first.type === "rule") break;
    const ls = lines(first);
    let k = 0;
    while (k < ls.length && isFurniture(lineText(ls[k]!))) k++;
    if (k === 0) break;
    if (k >= ls.length) {
      out.shift();
      continue;
    }
    const kept = ls.slice(k).flatMap((l, idx) => (idx === 0 ? l : [{ text: LINE_BREAK, marks: [] }, ...l]));
    out[0] = { ...first, inlines: kept };
    break;
  }
  while (out.length > 0 && NAV_ONLY.test(blockText(out[out.length - 1]!).trim())) out.pop();
  while (out[0]?.type === "rule") out.shift();
  while (out[out.length - 1]?.type === "rule") out.pop();
  return out;
}

const MAX_READABILITY_DEPTH = 300;

export function extractStory(input: ExtractInput): ExtractResult {
  const raw = parseDocument(input.html);
  const classification = classifyPage(raw, input.httpStatus);
  const metadata = input.extractMetadata
    ? extractMetadata({
        doc: raw,
        originalUrl: input.originalUrl,
        profile: input.profile,
        detectMultipart: input.detectMultipart,
      })
    : { ...EMPTY_META };
  const imagesSkipped = safeSelectAll(raw, "article img, main img, .entry-content img, .post img, .story img").length;
  const result: ExtractResult = {
    pageKind: classification.kind,
    pageReason: classification.reason,
    redirectTo: classification.redirectTo,
    method: null,
    confidence: 0,
    blocks: [],
    metadata,
    warnings: [],
    stats: { words: 0, paragraphs: 0, readingTimeMin: 0 },
    imagesSkipped,
  };
  const structured = input.mode === "auto" ? fromStructured(raw) : [];
  // An app-shell page with the story in its structured data is still a story.
  if ((classification.kind === "empty" || classification.kind === "ad_only") && structured.length > 0) {
    result.pageKind = "story";
    result.pageReason = "";
  } else if (classification.kind !== "story") return result;
  const cleaned = parseDocument(input.html);
  cleanDocument(cleaned, input.profile?.removeSelectors ?? []);
  const cleanedHtml = cleaned.documentElement.outerHTML;

  const candidates: { method: ExtractionMethod; blocks: Block[] }[] = [];
  const wanted = (m: ExtractionMode) => input.mode === "auto" || input.mode === m;
  if (wanted("profile") && input.profile?.contentSelectors?.length)
    candidates.push({ method: "profile", blocks: fromProfile(cleaned, input.profile.contentSelectors) });
  let byline: string | null = null;
  // Readability slows down sharply on very deep trees; such pages use the other methods.
  const tooDeep = !!cleaned.body && maxDepth(cleaned.body) > MAX_READABILITY_DEPTH;
  if (wanted("readability") && !tooDeep) {
    const r = fromReadability(cleanedHtml);
    byline = r.byline;
    candidates.push({ method: "readability", blocks: r.blocks });
  }
  if (input.mode === "auto" && structured.length) candidates.push({ method: "structured", blocks: structured });
  if (wanted("generic")) candidates.push({ method: "generic", blocks: fromGeneric(cleaned) });

  if (input.extractMetadata && !metadata.author && byline)
    metadata.author = byline.replace(/^(written\s+)?by[:\s]+/i, "").trim() || null;

  const usable = candidates.filter((c) => wordCountOf(c.blocks) >= 30);
  let chosen = usable[0] ?? null;
  const readability = usable.find((c) => c.method === "readability");
  const generic = usable.find((c) => c.method === "generic");
  // Readability sometimes keeps only the first of several story containers; prefer a clearly longer generic result.
  if (
    chosen?.method === "readability" &&
    generic &&
    wordCountOf(generic.blocks) >= 1.3 * wordCountOf(chosen.blocks) &&
    overlap(chosen.blocks, generic.blocks) > 0.8
  ) {
    chosen = generic;
  }
  if (!chosen) {
    result.warnings.push({
      code: "nothing_found",
      message:
        "No story text could be found with the selected method. Try another extraction mode, add selectors to the source profile, or paste the text manually.",
    });
    return result;
  }

  const blocks = trimEdges(chosen.blocks, metadata);
  const words = wordCountOf(blocks);
  const paragraphs = blocks.filter((b) => b.type === "paragraph" || b.type === "quote").length;
  let confidence = BASE_CONFIDENCE[chosen.method];
  if (words < 150) confidence *= 0.6;
  else if (words < 400) confidence *= 0.85;
  if (paragraphs < 3) confidence *= 0.8;
  if (readability && generic) {
    const agreement = overlap(readability.blocks, generic.blocks);
    if (agreement >= 0.8) confidence = Math.min(0.98, confidence + 0.1);
    else if (agreement < 0.4) {
      confidence *= 0.8;
      if (input.integrityChecks)
        result.warnings.push({
          code: "methods_disagree",
          message: "Different extraction methods found different text. Compare the result with the source page.",
        });
    }
  }

  result.method = chosen.method;
  result.blocks = blocks;
  result.confidence = Math.round(confidence * 100) / 100;
  result.stats = { words, paragraphs, readingTimeMin: words === 0 ? 0 : Math.max(1, Math.round(words / 230)) };

  if (input.integrityChecks)
    result.warnings.push(...integrityWarnings(input.html, blocks, result.confidence, imagesSkipped));
  return result;
}

const TERMINAL = /[.!?…"'”’)\]*~]\s*$/;

export function integrityWarnings(
  html: string,
  blocks: Block[],
  confidence: number,
  imagesSkipped: number,
): IntegrityWarning[] {
  const warnings: IntegrityWarning[] = [];
  const words = wordCountOf(blocks);
  const text = blocks.map(blockText).join("\n");
  const last = blocks.filter((b) => b.type !== "rule").at(-1);
  if (confidence < 0.6)
    warnings.push({
      code: "low_confidence",
      message: "Low extraction confidence: check that this is the whole story and nothing else.",
    });
  if (words < 150)
    warnings.push({ code: "short", message: `Only ${words} words were found; the archived page may be incomplete.` });
  if (last && !TERMINAL.test(blockText(last)))
    warnings.push({ code: "ends_abruptly", message: "The text ends mid-sentence; the archived copy may be cut off." });
  if (!/<\/html>\s*$/i.test(html.trim()) && !/<\/body>/i.test(html))
    warnings.push({ code: "partial_capture", message: "The archived HTML ends early; the capture may be incomplete." });
  if (/�|â€|Ã[\u0080-¿]/.test(text))
    warnings.push({
      code: "encoding",
      message: "Some characters look garbled (text encoding). Check punctuation and accented letters.",
    });
  if (/\b(to be continued|continued in (the )?next|end of part \w+|continues in part)\b/i.test(text))
    warnings.push({
      code: "continues",
      message: "The story says it continues in another part. Import further parts separately.",
    });
  if (imagesSkipped > 0)
    warnings.push({
      code: "images_skipped",
      message: `${imagesSkipped} image${imagesSkipped === 1 ? " was" : "s were"} not imported (images are never copied).`,
    });
  return warnings;
}
