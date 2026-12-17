import { countWordsIn, safeSelectAll, textOf, type Doc } from "./dom";

/**
 * Removes page furniture: scripts, styles, embedded frames, forms, navigation, headers,
 * footers, sidebars, ads, banners, popups, cookie notices, social and share widgets,
 * recommendations, comment sections, tracking and the Wayback toolbar.
 *
 * Only whole elements are removed; text inside the story is never edited. A matched element
 * that holds most of the page's prose is kept (a story wrapper with an unlucky class name).
 */

const ALWAYS_REMOVE = [
  "script",
  "style",
  "noscript",
  "template",
  "iframe",
  "frame",
  "frameset",
  "object",
  "embed",
  "applet",
  "form",
  "button",
  "input",
  "select",
  "textarea",
  "svg",
  "canvas",
  "video",
  "audio",
  "map",
  "link",
  "meta",
  "base",
  "img",
  "picture",
  "#wm-ipp-base",
  "#wm-ipp",
  "#wm-ipp-print",
  "#donato",
  ".wb-autocomplete-suggestions",
];

const STRUCTURAL = [
  "nav",
  "header",
  "footer",
  "aside",
  "[role=navigation]",
  "[role=banner]",
  "[role=contentinfo]",
  "[role=complementary]",
  "[role=search]",
  "[role=dialog]",
  "[aria-hidden=true]",
  "[hidden]",
];

/** Class or id tokens that mark furniture. Matched as whole tokens (split on -, _ and spaces). */
const FURNITURE_TOKENS = new Set([
  "ad",
  "ads",
  "adv",
  "advert",
  "adverts",
  "advertisement",
  "advertising",
  "adsense",
  "adsbygoogle",
  "adbox",
  "adblock",
  "adslot",
  "adunit",
  "dfp",
  "banner",
  "sponsor",
  "sponsored",
  "sponsors",
  "promo",
  "promotion",
  "promoted",
  "popup",
  "pop",
  "modal",
  "overlay",
  "lightbox",
  "interstitial",
  "cookie",
  "cookies",
  "consent",
  "gdpr",
  "social",
  "share",
  "sharing",
  "sharethis",
  "addthis",
  "facebook",
  "twitter",
  "newsletter",
  "subscribe",
  "signup",
  "related",
  "recommended",
  "recommendations",
  "popular",
  "trending",
  "outbrain",
  "taboola",
  "sidebar",
  "widget",
  "widgets",
  "nav",
  "navbar",
  "navigation",
  "menu",
  "breadcrumb",
  "breadcrumbs",
  "pagination",
  "pager",
  "footer",
  "masthead",
  "topbar",
  "comments",
  "comment",
  "disqus",
  "respond",
  "reply",
  "tracking",
  "analytics",
  "counter",
  "hitcounter",
  "rating",
  "ratings",
  "vote",
  "votes",
  "tags",
  "tagcloud",
]);

function tokens(el: Element): string[] {
  const raw = `${el.getAttribute("class") ?? ""} ${el.getAttribute("id") ?? ""}`.toLowerCase();
  return raw.split(/[\s_-]+/).filter(Boolean);
}

function hiddenByStyle(el: Element): boolean {
  const style = (el.getAttribute("style") ?? "").toLowerCase().replace(/\s+/g, "");
  return style.includes("display:none") || style.includes("visibility:hidden");
}

export interface CleanReport {
  removed: number;
  images: number;
  keptGuarded: number;
}

/** Mutates `doc`. `extraRemove` are profile selectors. */
export function cleanDocument(doc: Doc, extraRemove: string[] = []): CleanReport {
  const body = doc.body;
  const report: CleanReport = { removed: 0, images: safeSelectAll(doc, "img, picture").length, keptGuarded: 0 };
  if (!body) return report;
  const totalWords = countWordsIn(textOf(body)) || 1;

  const drop = (el: Element, guarded: boolean) => {
    if (!el.parentNode || el === body || el === doc.documentElement) return;
    if (guarded && countWordsIn(textOf(el)) / totalWords > 0.5) {
      report.keptGuarded++;
      return;
    }
    el.remove();
    report.removed++;
  };

  for (const sel of ALWAYS_REMOVE) for (const el of safeSelectAll(doc, sel)) drop(el, false);
  for (const sel of extraRemove) for (const el of safeSelectAll(body, sel)) drop(el, false);
  for (const sel of STRUCTURAL) for (const el of safeSelectAll(body, sel)) drop(el, true);
  for (const el of safeSelectAll(body, "[class], [id], [style]")) {
    if (!el.parentNode) continue;
    if (hiddenByStyle(el) || tokens(el).some((t) => FURNITURE_TOKENS.has(t))) drop(el, true);
  }
  // Short blocks that are mostly links: link lists, sponsor columns, "more stories" boxes.
  for (const el of safeSelectAll(body, "td, div, ul, ol, p, table, center, font")) {
    if (!el.parentNode) continue;
    const words = countWordsIn(textOf(el));
    if (words === 0 || words >= 40) continue;
    const linkWords = safeSelectAll(el, "a").reduce((n, a) => n + countWordsIn(textOf(a)), 0);
    if (linkWords / words > 0.5) drop(el, true);
  }
  // HTML comments carry nothing for readers (and the Wayback toolbar markers).
  const walker = doc.createTreeWalker(body, 128 /* NodeFilter.SHOW_COMMENT */);
  const comments: Node[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) comments.push(n);
  for (const c of comments) c.parentNode?.removeChild(c);
  return report;
}
