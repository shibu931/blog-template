import type { PageKind } from "../shared";
import { countWordsIn, safeSelectAll, textOf, type Doc } from "./dom";

/**
 * Decides whether an archived page is a story at all. Runs on the raw page (before cleaning),
 * so ad-only and parked-domain pages are recognised by what they are made of.
 */

const FOR_SALE =
  /\b(this domain (name )?(is|may be) for sale|buy this domain|domain (is )?parked|parked (free|domain)|hugedomains|sedo(parking)?\b|afternic|dan\.com|domain for sale|make an offer on this domain)/i;
const ARCHIVE_ERROR =
  /\b(wayback machine (has not|doesn't have|does not have)|hrm\.\s*the wayback machine|this url has been excluded from the wayback machine|got an http \d{3} response at crawl time|snapshot cannot be displayed|the wayback machine is (currently )?(unavailable|over capacity))/i;

export interface Classification {
  kind: PageKind;
  reason: string;
  /** For meta-refresh or script redirect pages. */
  redirectTo: string | null;
}

export function classifyPage(doc: Doc, httpStatus: number): Classification {
  const body = doc.body;
  const text = textOf(body);
  const words = countWordsIn(text);

  if (ARCHIVE_ERROR.test(text) && words < 400)
    return { kind: "archive_error", reason: "The archive shows an error page instead of the story.", redirectTo: null };
  if (httpStatus >= 400)
    return { kind: "archive_error", reason: `The source answered HTTP ${httpStatus}.`, redirectTo: null };

  const refresh = doc.querySelector('meta[http-equiv="refresh" i]')?.getAttribute("content") ?? "";
  const refreshTo = refresh.match(/url\s*=\s*['"]?([^'";]+)/i)?.[1]?.trim() ?? null;
  const scriptRedirect =
    safeSelectAll(doc, "script")
      .map((s) => s.textContent ?? "")
      .join("\n")
      .match(/(?:window\.|document\.)?location(?:\.href)?\s*=\s*['"]([^'"]+)['"]/)?.[1] ?? null;
  if ((refreshTo || scriptRedirect) && words < 80) {
    return {
      kind: "redirect",
      reason: "This page only forwards visitors to another address.",
      redirectTo: refreshTo ?? scriptRedirect,
    };
  }

  if (FOR_SALE.test(text) && words < 600)
    return {
      kind: "for_sale",
      reason: "This is a domain-for-sale or parked page, not the original site.",
      redirectTo: null,
    };
  if (words < 30) return { kind: "empty", reason: "The page has almost no text.", redirectTo: null };

  const linkWords = safeSelectAll(body ?? doc, "a").reduce((n, a) => n + countWordsIn(textOf(a)), 0);
  // Prose = paragraphs (or loose text in old table layouts) of 20+ words that are not links.
  const prose = safeSelectAll(body ?? doc, "p, div, td, font").filter((el) => {
    const own =
      el.tagName.toLowerCase() === "p"
        ? textOf(el)
        : [...el.childNodes]
            .filter((c) => c.nodeType === 3)
            .map((c) => c.textContent ?? "")
            .join(" ");
    return countWordsIn(own) >= 20;
  }).length;
  if (linkWords / Math.max(1, words) > 0.6 && prose < 2) {
    return {
      kind: "ad_only",
      reason: "The page is almost entirely links and adverts, with no story text.",
      redirectTo: null,
    };
  }
  return { kind: "story", reason: "", redirectTo: null };
}
