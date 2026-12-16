import sanitizeHtml from "sanitize-html";

/**
 * Policy for `htmlBlock` content (ARCHITECTURE.md §6.2/§6.3): a small allowlist of text,
 * list and table markup. No scripts, styles, event handlers, iframes, forms or images
 * (media comes from the library in Phase 8, video from the embed node). Links keep only
 * http(s)/mailto and are forced to rel="noopener noreferrer nofollow ugc".
 * Used on save (stored sanitized) and again at render as defense in depth.
 */
const OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: [
    "p",
    "br",
    "div",
    "span",
    "h2",
    "h3",
    "h4",
    "ul",
    "ol",
    "li",
    "a",
    "strong",
    "b",
    "em",
    "i",
    "u",
    "s",
    "code",
    "pre",
    "blockquote",
    "hr",
    "table",
    "thead",
    "tbody",
    "tfoot",
    "tr",
    "th",
    "td",
    "caption",
    "sub",
    "sup",
    "small",
    "mark",
    "kbd",
  ],
  allowedAttributes: {
    a: ["href", "title", "rel"],
    th: ["colspan", "rowspan", "scope"],
    td: ["colspan", "rowspan"],
    ol: ["start"],
  },
  allowedSchemes: ["http", "https", "mailto"],
  allowedSchemesAppliedToAttributes: ["href"],
  allowProtocolRelative: false,
  disallowedTagsMode: "discard",
  // Text of discarded script/style elements is dropped too (the default keeps no text for these).
  nonTextTags: ["script", "style", "textarea", "option", "noscript", "iframe", "object", "embed", "template"],
  transformTags: {
    a: (tagName, attribs) => ({
      tagName,
      attribs: { ...attribs, rel: "noopener noreferrer nofollow ugc" },
    }),
  },
};

export function sanitizeHtmlBlock(html: string): string {
  return sanitizeHtml(html, OPTIONS).trim();
}
