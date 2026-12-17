import type { PostDocument } from "@/editor/document";
import { countWordsIn } from "./dom";

/**
 * Converts story markup into the editor's document model.
 *
 * Text is preserved exactly as the page presents it: wording, punctuation, dialogue,
 * capitalisation and paragraph order are untouched. The only changes are the ones a browser
 * makes when displaying HTML (runs of whitespace shown as one space; non-breaking spaces as
 * spaces; leading/trailing spaces of a paragraph dropped). There is no word filtering of
 * any kind. Links keep their text and lose their address (unrelated outbound links), images
 * are not imported, and inline emphasis (bold, italic, underline) is kept.
 */

type Mark = "bold" | "italic" | "underline";
export interface Inline {
  text: string;
  marks: Mark[];
}
export interface Block {
  type: "paragraph" | "heading" | "quote" | "rule";
  level?: 2 | 3 | 4;
  inlines: Inline[];
  /** `<br>` inside a paragraph, kept as a line break. */
}

const BLOCK_TAGS = new Set([
  "p",
  "div",
  "section",
  "article",
  "main",
  "blockquote",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "ul",
  "ol",
  "li",
  "dl",
  "dt",
  "dd",
  "table",
  "tbody",
  "thead",
  "tr",
  "td",
  "th",
  "center",
  "pre",
  "figure",
  "figcaption",
  "hr",
  "address",
  "body",
]);
const HEADING_LEVEL: Record<string, 2 | 3 | 4> = { h1: 2, h2: 2, h3: 3, h4: 4, h5: 4, h6: 4 };
const MARKS: Record<string, Mark> = {
  b: "bold",
  strong: "bold",
  i: "italic",
  em: "italic",
  cite: "italic",
  u: "underline",
  ins: "underline",
};
const BREAK = "\u2028"; // internal marker for <br>, never present in collapsed text
export const LINE_BREAK = BREAK;

export function elementToBlocks(root: Element): Block[] {
  const blocks: Block[] = [];
  let current: Inline[] = [];
  let currentType: Block["type"] = "paragraph";
  let currentLevel: Block["level"];
  let quoteDepth = 0;

  const flush = () => {
    const inlines = tidy(current);
    if (inlines.length > 0) {
      // Old sites separate paragraphs with <br><br>: split there.
      for (const part of splitOnDoubleBreak(inlines)) {
        if (part.length)
          blocks.push({
            type: currentType === "paragraph" && quoteDepth > 0 ? "quote" : currentType,
            level: currentLevel,
            inlines: part,
          });
      }
    }
    current = [];
    currentType = "paragraph";
    currentLevel = undefined;
  };

  const walk = (node: Node, marks: Mark[]) => {
    if (node.nodeType === 3) {
      const text = (node.nodeValue ?? "").replace(/[\s ]+/g, " ");
      if (text) current.push({ text, marks });
      return;
    }
    if (node.nodeType !== 1) return;
    const el = node as Element;
    const tag = el.tagName.toLowerCase();
    if (tag === "br") {
      current.push({ text: BREAK, marks: [] });
      return;
    }
    if (tag === "hr") {
      flush();
      blocks.push({ type: "rule", inlines: [] });
      return;
    }
    const mark = MARKS[tag];
    const nextMarks = mark && !marks.includes(mark) ? [...marks, mark] : marks;
    if (HEADING_LEVEL[tag]) {
      flush();
      currentType = "heading";
      currentLevel = HEADING_LEVEL[tag];
      for (const child of [...el.childNodes]) walk(child, nextMarks);
      flush();
      return;
    }
    if (tag === "blockquote") {
      flush();
      quoteDepth++;
      for (const child of [...el.childNodes]) walk(child, nextMarks);
      flush();
      quoteDepth--;
      return;
    }
    const isBlock = BLOCK_TAGS.has(tag);
    if (isBlock) flush();
    for (const child of [...el.childNodes]) walk(child, nextMarks);
    if (isBlock) flush();
  };

  walk(root, []);
  flush();
  return blocks;
}

/** Merges neighbours with equal marks, trims paragraph edges and around breaks, drops empties. */
function tidy(inlines: Inline[]): Inline[] {
  const merged: Inline[] = [];
  for (const i of inlines) {
    const prev = merged[merged.length - 1];
    if (prev && prev.text !== BREAK && i.text !== BREAK && sameMarks(prev.marks, i.marks)) prev.text += i.text;
    else merged.push({ text: i.text, marks: i.marks });
  }
  // Collapse spaces across inline boundaries ("a " + " b").
  for (let k = 1; k < merged.length; k++) {
    if (merged[k - 1]!.text.endsWith(" ") && merged[k]!.text.startsWith(" "))
      merged[k]!.text = merged[k]!.text.slice(1);
  }
  // Trim around breaks and at the edges.
  for (let k = 0; k < merged.length; k++) {
    const atStart = k === 0 || merged[k - 1]!.text === BREAK;
    const atEnd = k === merged.length - 1 || merged[k + 1]!.text === BREAK;
    if (merged[k]!.text === BREAK) continue;
    if (atStart) merged[k]!.text = merged[k]!.text.replace(/^ +/, "");
    if (atEnd) merged[k]!.text = merged[k]!.text.replace(/ +$/, "");
  }
  const out = merged.filter((i) => i.text !== "");
  // No leading/trailing breaks.
  while (out[0]?.text === BREAK) out.shift();
  while (out[out.length - 1]?.text === BREAK) out.pop();
  return out.some((i) => i.text !== BREAK && i.text.trim() !== "") ? out : [];
}

function splitOnDoubleBreak(inlines: Inline[]): Inline[][] {
  const parts: Inline[][] = [[]];
  for (let k = 0; k < inlines.length; k++) {
    const i = inlines[k]!;
    if (i.text === BREAK) {
      let n = k;
      while (inlines[n + 1]?.text === BREAK) n++;
      if (n > k) {
        parts.push([]);
        k = n;
        continue;
      }
    }
    parts[parts.length - 1]!.push(i);
  }
  return parts
    .map((p) => {
      while (p[0]?.text === BREAK) p.shift();
      while (p[p.length - 1]?.text === BREAK) p.pop();
      return p;
    })
    .filter((p) => p.some((i) => i.text !== BREAK && i.text.trim() !== ""));
}

const sameMarks = (a: Mark[], b: Mark[]) => a.length === b.length && a.every((m) => b.includes(m));

const MAX_TEXT_NODE = 20_000;

function inlineNodes(inlines: Inline[]) {
  const out: ({ type: "text"; text: string; marks?: { type: Mark }[] } | { type: "hardBreak" })[] = [];
  for (const i of inlines) {
    if (i.text === BREAK) {
      out.push({ type: "hardBreak" });
      continue;
    }
    for (let s = 0; s < i.text.length; s += MAX_TEXT_NODE) {
      const text = i.text.slice(s, s + MAX_TEXT_NODE);
      out.push(
        i.marks.length
          ? { type: "text", text, marks: [...i.marks].sort().map((type) => ({ type })) }
          : { type: "text", text },
      );
    }
  }
  return out;
}

export function blocksToDocument(blocks: Block[]): PostDocument {
  const content: unknown[] = [];
  for (const b of blocks) {
    if (b.type === "rule") content.push({ type: "horizontalRule" });
    else if (b.type === "heading")
      content.push({ type: "heading", attrs: { level: b.level ?? 2 }, content: inlineNodes(b.inlines) });
    else if (b.type === "quote")
      content.push({ type: "blockquote", content: [{ type: "paragraph", content: inlineNodes(b.inlines) }] });
    else content.push({ type: "paragraph", content: inlineNodes(b.inlines) });
  }
  return { type: "doc", content } as PostDocument;
}

/** Plain text, paragraphs separated by blank lines, breaks as newlines. */
export function blocksToText(blocks: Block[]): string {
  return blocks
    .filter((b) => b.type !== "rule")
    .map((b) => b.inlines.map((i) => (i.text === BREAK ? "\n" : i.text)).join(""))
    .join("\n\n");
}

export function blockText(b: Block): string {
  return b.inlines.map((i) => (i.text === BREAK ? " " : i.text)).join("");
}

export function wordCountOf(blocks: Block[]): number {
  return blocks.reduce((n, b) => n + countWordsIn(blockText(b)), 0);
}

/** Plain text (as pasted by a person, manual fallback) → blocks, one per blank-line-separated paragraph. */
export function textToBlocks(text: string): Block[] {
  return text
    .replace(/\r\n?/g, "\n")
    .split(/\n{2,}/)
    .map((p) => p.replace(/[ \t ]+/g, " ").trim())
    .filter(Boolean)
    .map((p) => {
      const lines = p.split("\n").map((l) => l.trim());
      const inlines: Inline[] = [];
      lines.forEach((l, k) => {
        if (k > 0) inlines.push({ text: BREAK, marks: [] });
        if (l) inlines.push({ text: l, marks: [] });
      });
      return { type: "paragraph" as const, inlines };
    });
}
