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

const WRAPPERS = new Set(["DIV", "SPAN", "FONT", "CENTER", "SECTION"]);

/** The single element child of `el` when it has nothing else but whitespace and comments. */
function onlyChild(el: Element): Element | null {
  let found: Element | null = null;
  for (let n = el.firstChild; n; n = n.nextSibling) {
    if (n.nodeType === 1) {
      if (found) return null;
      found = n as Element;
    } else if (n.nodeType === 3 && (n.textContent ?? "").trim() !== "") return null;
  }
  return found;
}

/**
 * Collapses chains of wrapper elements that each hold only one other wrapper (generated
 * layouts nest thousands deep, which makes every later step slow). The element with
 * attributes is kept, so class and id names used by profiles and Readability survive; no
 * text is touched. Linear in the number of elements.
 */
export function collapseWrappers(root: Element): number {
  let collapsed = 0;
  for (const el of safeSelectAll(root, "div, span, font, center, section")) {
    const parent = el.parentElement;
    if (!parent || parent === root || !WRAPPERS.has(parent.tagName) || onlyChild(parent) !== el) continue;
    if (parent.attributes.length === 0) {
      parent.replaceWith(el);
      collapsed++;
    } else if (el.attributes.length === 0 && parent.tagName === el.tagName) {
      while (el.firstChild) parent.insertBefore(el.firstChild, el);
      el.remove();
      collapsed++;
    }
  }
  return collapsed;
}

/** Deepest element nesting under `root`, without recursion. */
export function maxDepth(root: Element): number {
  let max = 0;
  const stack: [Element, number][] = [[root, 0]];
  while (stack.length) {
    const [el, d] = stack.pop()!;
    if (d > max) max = d;
    for (let c = el.firstElementChild; c; c = c.nextElementSibling) stack.push([c, d + 1]);
  }
  return max;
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
  collapseWrappers(body);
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
