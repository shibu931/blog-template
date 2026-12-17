import type { ExtractedMetadata } from "../shared";
import { hostMatches, unwrapWayback } from "../url";
import { safeSelectAll, textOf, type Doc } from "./dom";

/**
 * Metadata from the original page, read BEFORE cleaning (breadcrumbs, bylines and tag lists
 * live in the furniture that cleaning removes). Every field is taken from the page or left
 * empty: nothing is guessed or generated.
 */

export interface MetadataProfile {
  titleSelector?: string;
  authorSelector?: string;
  dateSelector?: string;
  categorySelector?: string;
  tagSelector?: string;
}

const meta = (doc: Doc, ...names: string[]): string | null => {
  for (const n of names) {
    for (const el of safeSelectAll(doc, `meta[name="${n}" i], meta[property="${n}" i], meta[itemprop="${n}" i]`)) {
      const v = (el.getAttribute("content") ?? "").trim();
      if (v) return v;
    }
  }
  return null;
};

const firstText = (doc: Doc, selector: string | undefined): string | null => {
  if (!selector) return null;
  for (const el of safeSelectAll(doc, selector)) {
    const t = textOf(el);
    if (t) return t;
  }
  return null;
};

/** JSON-LD objects on the page (Article-like ones first). Malformed blocks are ignored. */
function jsonLd(doc: Doc): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  for (const el of safeSelectAll(doc, 'script[type="application/ld+json" i]')) {
    try {
      const data: unknown = JSON.parse(el.textContent ?? "");
      const visit = (v: unknown) => {
        if (Array.isArray(v)) return v.forEach(visit);
        if (v && typeof v === "object") {
          const o = v as Record<string, unknown>;
          if (Array.isArray(o["@graph"])) visit(o["@graph"]);
          out.push(o);
        }
      };
      visit(data);
    } catch {
      // ignore
    }
  }
  const articleLike = (o: Record<string, unknown>) =>
    /Article|BlogPosting|CreativeWork|Book|Chapter|ShortStory/i.test(String(o["@type"] ?? ""));
  return [...out.filter(articleLike), ...out.filter((o) => !articleLike(o))];
}

const str = (v: unknown): string | null => {
  if (typeof v === "string" && v.trim()) return v.trim();
  if (Array.isArray(v)) return str(v[0]);
  if (v && typeof v === "object" && "name" in v) return str((v as { name: unknown }).name);
  return null;
};

function isoDate(v: string | null): string | null {
  if (!v) return null;
  const d = new Date(v.trim());
  if (Number.isNaN(d.getTime())) return null;
  const year = d.getUTCFullYear();
  if (year < 1990 || d.getTime() > Date.now() + 86_400_000) return null;
  return d.toISOString();
}

/** "Story Title - Site Name" / "Site | Story" → the part that is not the site name. */
function stripSiteName(title: string, siteName: string | null): string {
  const parts = title.split(/\s+[|–—\-:»]\s+/);
  if (parts.length < 2) return title.trim();
  if (siteName) {
    const rest = parts.filter((p) => p.trim().toLowerCase() !== siteName.trim().toLowerCase());
    if (rest.length && rest.length < parts.length) return rest.join(" - ").trim();
  }
  // Without a known site name, keep the longest segment (site names are usually shorter).
  return parts.reduce((a, b) => (b.trim().length > a.trim().length ? b : a)).trim();
}

const WORD_NUMBERS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  first: 1,
  second: 2,
  third: 3,
  fourth: 4,
  fifth: 5,
  sixth: 6,
  seventh: 7,
  eighth: 8,
  ninth: 9,
  tenth: 10,
  final: NaN,
};

function romanToInt(s: string): number | null {
  const map: Record<string, number> = { i: 1, v: 5, x: 10, l: 50, c: 100 };
  let total = 0;
  const lower = s.toLowerCase();
  for (let k = 0; k < lower.length; k++) {
    const v = map[lower[k]!];
    if (!v) return null;
    const next = map[lower[k + 1] ?? ""] ?? 0;
    total += v < next ? -v : v;
  }
  return total > 0 && total < 200 ? total : null;
}

function toNumber(token: string): number | null {
  if (/^\d{1,3}$/.test(token)) return Number(token);
  const w = WORD_NUMBERS[token.toLowerCase()];
  if (w !== undefined) return Number.isNaN(w) ? null : w;
  if (/^[ivxlc]{1,6}$/i.test(token)) return romanToInt(token);
  return null;
}

const PART_PATTERNS: RegExp[] = [
  /[\s(\[,:\-–—]*\b(?:part|pt\.?|chapter|ch\.?|episode|ep\.?|book|installment|instalment)\s*#?\s*(\d{1,3}|[ivxlc]{1,6}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b(?:\s*(?:of|\/)\s*\d{1,3})?[)\]]?/i,
  /[\s(\[]*\b(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)\s+(?:part|chapter|installment)\b[)\]]?/i,
  /\s*[(\[](\d{1,3})\s*(?:of|\/)\s*\d{1,3}[)\]]/i,
];

/** Part number and series title from a story title ("The Lake House, Part 3" → 3, "The Lake House"). */
export function detectPart(title: string): { partNumber: number | null; seriesTitle: string | null } {
  for (const re of PART_PATTERNS) {
    const m = title.match(re);
    if (!m) continue;
    const n = toNumber(m[1]!);
    if (n === null) continue;
    const series = title
      .replace(m[0], " ")
      .replace(/\s+/g, " ")
      .replace(/[\s,:;\-–—|]+$/, "")
      .replace(/^[\s,:;\-–—|]+/, "")
      .trim();
    return { partNumber: n, seriesTitle: series || null };
  }
  return { partNumber: null, seriesTitle: null };
}

const NEXT_TEXT =
  /^(next( part| chapter| page| story)?|continue( reading)?|part \d+ ?[»>→]|[»>→]{1,2}|read part \d+)\s*[»>→]*$/i;
const PREV_TEXT = /^([«<←]{1,2}\s*)?(prev(ious)?( part| chapter| page| story)?|back to part \d+|[«<←] ?part \d+)$/i;

function resolveLink(href: string | null, base: string, originalHost: string): string | null {
  if (!href || href.startsWith("#") || /^(javascript|mailto|tel):/i.test(href)) return null;
  try {
    const url = new URL(unwrapWayback(new URL(href, base).toString()));
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (!hostMatches(url.hostname, originalHost)) return null; // other parts live on the same site
    url.hash = "";
    return url.toString();
  } catch {
    return null;
  }
}

export interface MetadataInput {
  doc: Doc;
  /** The page's original address (links are resolved against it). */
  originalUrl: string;
  profile?: MetadataProfile;
  detectMultipart: boolean;
}

export function extractMetadata({ doc, originalUrl, profile = {}, detectMultipart }: MetadataInput): ExtractedMetadata {
  const ld = jsonLd(doc);
  const ldFirst = (key: string) => {
    for (const o of ld) {
      const v = str(o[key]);
      if (v) return v;
    }
    return null;
  };
  const siteName = meta(doc, "og:site_name", "application-name");
  const originalHost = new URL(originalUrl).hostname;

  const h1 =
    safeSelectAll(doc, "h1")
      .map(textOf)
      .find((t) => t.length > 1 && t.length < 300) ?? null;
  const docTitle = textOf(doc.querySelector("title"));
  const title =
    firstText(doc, profile.titleSelector) ??
    meta(doc, "og:title", "twitter:title") ??
    ldFirst("headline") ??
    ldFirst("name") ??
    h1 ??
    (docTitle ? stripSiteName(docTitle, siteName) : null);

  const subtitle =
    safeSelectAll(doc, ".subtitle, .sub-title, .entry-subtitle, h1 + h2")
      .map(textOf)
      .find((t) => t && t.length < 200) ?? null;

  const byline =
    safeSelectAll(doc, "[rel=author], [itemprop=author], .author, .byline, .by-author, .post-author, .entry-author")
      .map(textOf)
      .map((t) => t.replace(/^(written\s+)?by[:\s]+/i, "").trim())
      .find((t) => t.length > 1 && t.length <= 80) ?? null;
  const author =
    firstText(doc, profile.authorSelector)
      ?.replace(/^(written\s+)?by[:\s]+/i, "")
      .trim() ||
    meta(doc, "author", "article:author", "dc.creator") ||
    ldFirst("author") ||
    byline;

  const publishedAt =
    isoDate(firstText(doc, profile.dateSelector)) ??
    isoDate(meta(doc, "article:published_time", "datePublished", "date", "dc.date", "pubdate")) ??
    isoDate(ldFirst("datePublished")) ??
    isoDate(doc.querySelector("time[datetime]")?.getAttribute("datetime") ?? null) ??
    isoDate(doc.querySelector("[itemprop=datePublished]")?.getAttribute("content") ?? null);

  const crumbs = safeSelectAll(
    doc,
    ".breadcrumb a, .breadcrumbs a, nav[aria-label*=breadcrumb i] a, [itemtype*=BreadcrumbList] [itemprop=name]",
  )
    .map(textOf)
    .filter((t) => t && !/^(home|index|main|start)$/i.test(t) && t !== title);
  const category =
    firstText(doc, profile.categorySelector) ??
    meta(doc, "article:section") ??
    crumbs[0] ??
    textOf(doc.querySelector("a[rel~=category]")) ??
    null;
  const subcategory = crumbs.length > 1 && crumbs[1] !== category ? crumbs[1]! : null;

  const tagSet = new Map<string, string>();
  const addTag = (t: string) => {
    const v = t.trim().replace(/^#/, "");
    if (v && v.length <= 60 && !tagSet.has(v.toLowerCase())) tagSet.set(v.toLowerCase(), v);
  };
  if (profile.tagSelector) safeSelectAll(doc, profile.tagSelector).forEach((el) => addTag(textOf(el)));
  safeSelectAll(doc, 'meta[property="article:tag" i]').forEach((el) => addTag(el.getAttribute("content") ?? ""));
  safeSelectAll(doc, "a[rel~=tag]").forEach((el) => addTag(textOf(el)));
  if (tagSet.size === 0) (meta(doc, "keywords") ?? "").split(",").forEach(addTag);

  const description = meta(doc, "description", "og:description", "twitter:description");

  let seriesTitle: string | null = null;
  let partNumber: number | null = null;
  let previousUrl: string | null = null;
  let nextUrl: string | null = null;
  const related: string[] = [];
  if (detectMultipart) {
    ({ seriesTitle, partNumber } = title ? detectPart(title) : { seriesTitle: null, partNumber: null });
    nextUrl = resolveLink(
      doc.querySelector("link[rel~=next], a[rel~=next]")?.getAttribute("href") ?? null,
      originalUrl,
      originalHost,
    );
    previousUrl = resolveLink(
      doc.querySelector("link[rel~=prev], a[rel~=prev], link[rel~=previous]")?.getAttribute("href") ?? null,
      originalUrl,
      originalHost,
    );
    const self = new URL(originalUrl).toString();
    for (const a of safeSelectAll(doc, "a[href]")) {
      const text = textOf(a);
      const href = resolveLink(a.getAttribute("href"), originalUrl, originalHost);
      if (!href || href === self) continue;
      const numbered = text.match(/\b(?:part|chapter|ch\.?)\s*(\d{1,3})\b/i);
      const n = numbered ? Number(numbered[1]) : null;
      if (!nextUrl && (NEXT_TEXT.test(text) || (n !== null && partNumber !== null && n === partNumber + 1)))
        nextUrl = href;
      else if (!previousUrl && (PREV_TEXT.test(text) || (n !== null && partNumber !== null && n === partNumber - 1)))
        previousUrl = href;
      else if (n !== null && !related.includes(href) && related.length < 20) related.push(href);
    }
  }

  return {
    title: title || null,
    subtitle,
    author: author || null,
    category: category || null,
    subcategory,
    tags: [...tagSet.values()].slice(0, 30),
    publishedAt,
    description: description || null,
    seriesTitle,
    partNumber,
    previousUrl,
    nextUrl,
    relatedUrls: related.filter((u) => u !== nextUrl && u !== previousUrl),
  };
}
