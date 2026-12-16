import { z } from "zod";

/**
 * Post body document model (ARCHITECTURE.md §6.2). Pure and isomorphic.
 *
 * Bodies are stored as ProseMirror-compatible JSON, never HTML. Phase 4 accepts the core
 * node set below; Phase 5 (TipTap editor) extends this schema with more nodes and marks
 * and raises CONTENT_SCHEMA_VERSION. Unknown nodes/marks are rejected on save.
 */
export const CONTENT_SCHEMA_VERSION = 1;

const MAX_TEXT = 20_000;
const MAX_DEPTH = 12;

const safeHref = z
  .string()
  .max(2048)
  .refine((href) => {
    if (href.startsWith("/") && !href.startsWith("//")) return true;
    try {
      return ["http:", "https:", "mailto:"].includes(new URL(href).protocol);
    } catch {
      return false;
    }
  }, "Links must be http(s), mailto or same-site paths.");

const markSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("bold") }).strict(),
  z.object({ type: z.literal("italic") }).strict(),
  z.object({ type: z.literal("code") }).strict(),
  z.object({ type: z.literal("link"), attrs: z.object({ href: safeHref }).strict() }).strict(),
]);

export type Mark = z.infer<typeof markSchema>;

export type InlineNode = { type: "text"; text: string; marks?: Mark[] } | { type: "hardBreak" };
export type BlockNode =
  | { type: "paragraph"; content?: InlineNode[] }
  | { type: "heading"; attrs: { level: 2 | 3 | 4 }; content?: InlineNode[] }
  | { type: "blockquote"; content: BlockNode[] }
  | { type: "bulletList"; content: ListItem[] }
  | { type: "orderedList"; attrs?: { start?: number }; content: ListItem[] };
export type ListItem = { type: "listItem"; content: BlockNode[] };
export interface PostDocument {
  type: "doc";
  content: BlockNode[];
}

const inlineSchema: z.ZodType<InlineNode> = z.discriminatedUnion("type", [
  z
    .object({
      type: z.literal("text"),
      text: z.string().min(1).max(MAX_TEXT),
      marks: z.array(markSchema).max(4).optional(),
    })
    .strict(),
  z.object({ type: z.literal("hardBreak") }).strict(),
]);

const listItemSchema: z.ZodType<ListItem> = z.lazy(() =>
  z.object({ type: z.literal("listItem"), content: z.array(blockSchema).min(1).max(50) }).strict(),
);

const blockSchema: z.ZodType<BlockNode> = z.lazy(() =>
  z.discriminatedUnion("type", [
    z.object({ type: z.literal("paragraph"), content: z.array(inlineSchema).max(500).optional() }).strict(),
    z
      .object({
        type: z.literal("heading"),
        attrs: z.object({ level: z.union([z.literal(2), z.literal(3), z.literal(4)]) }).strict(),
        content: z.array(inlineSchema).max(100).optional(),
      })
      .strict(),
    z.object({ type: z.literal("blockquote"), content: z.array(blockSchema).min(1).max(100) }).strict(),
    z.object({ type: z.literal("bulletList"), content: z.array(listItemSchema).min(1).max(200) }).strict(),
    z
      .object({
        type: z.literal("orderedList"),
        attrs: z
          .object({ start: z.number().int().min(0).max(10_000).optional() })
          .strict()
          .optional(),
        content: z.array(listItemSchema).min(1).max(200),
      })
      .strict(),
  ]),
);

function depth(node: unknown, level = 0): number {
  if (level > MAX_DEPTH) return level;
  const content = (node as { content?: unknown[] }).content;
  if (!Array.isArray(content)) return level;
  return Math.max(level, ...content.map((child) => depth(child, level + 1)));
}

export const postDocumentSchema: z.ZodType<PostDocument> = z
  .object({ type: z.literal("doc"), content: z.array(blockSchema).max(2000) })
  .strict()
  .refine((doc) => depth(doc) <= MAX_DEPTH, "The document is nested too deeply.")
  .refine((doc) => JSON.stringify(doc).length <= 1_000_000, "The document is too large (1 MB max).");

export const EMPTY_DOCUMENT: PostDocument = { type: "doc", content: [] };

// ---------------------------------------------------------------------------------------
// Plain-text body (Phase 4 input until the rich editor lands in Phase 5)
// ---------------------------------------------------------------------------------------

const HEADING = /^(#{2,4})\s+(.+)$/;

/**
 * Converts the plain-text body field into a document:
 * blank lines separate paragraphs, single newlines become line breaks, and lines starting
 * with "## ", "### " or "#### " become headings (levels 2–4).
 */
export function plainTextToDocument(input: string): PostDocument {
  const content: BlockNode[] = [];
  const blocks = input.replace(/\r\n?/g, "\n").split(/\n{2,}/);
  for (const raw of blocks) {
    const lines = raw.split("\n").map((l) => l.trimEnd());
    let paragraph: string[] = [];
    const flush = () => {
      const text = paragraph.filter((l) => l.trim()).map((l) => l.trim());
      if (text.length) {
        const inline: InlineNode[] = [];
        text.forEach((line, i) => {
          if (i > 0) inline.push({ type: "hardBreak" });
          inline.push({ type: "text", text: line });
        });
        content.push({ type: "paragraph", content: inline });
      }
      paragraph = [];
    };
    for (const line of lines) {
      const heading = HEADING.exec(line.trim());
      if (heading) {
        flush();
        content.push({
          type: "heading",
          attrs: { level: heading[1]!.length as 2 | 3 | 4 },
          content: [{ type: "text", text: heading[2]!.trim() }],
        });
      } else {
        paragraph.push(line);
      }
    }
    flush();
  }
  return { type: "doc", content };
}

function inlineText(nodes: InlineNode[] | undefined, breakAs = " "): string {
  return (nodes ?? []).map((n) => (n.type === "text" ? n.text : breakAs)).join("");
}

/** Inverse of `plainTextToDocument` for the text box (formatting marks are dropped). */
export function documentToPlainText(doc: PostDocument): string {
  const out: string[] = [];
  const walk = (blocks: BlockNode[], prefix = "") => {
    for (const block of blocks) {
      switch (block.type) {
        case "paragraph":
          out.push(prefix + inlineText(block.content, "\n"));
          break;
        case "heading":
          out.push(`${"#".repeat(block.attrs.level)} ${inlineText(block.content)}`);
          break;
        case "blockquote":
          walk(block.content, prefix);
          break;
        case "bulletList":
        case "orderedList":
          for (const item of block.content) walk(item.content, prefix);
          break;
      }
    }
  };
  walk(doc.content);
  return out.join("\n\n");
}

// ---------------------------------------------------------------------------------------
// Derived fields (computed on every save)
// ---------------------------------------------------------------------------------------

export interface TocEntry {
  id: string;
  level: 2 | 3 | 4;
  text: string;
}

export interface DerivedContent {
  /** Plain text of the body, paragraphs separated by blank lines (search, diff, analysis). */
  text: string;
  wordCount: number;
  charCount: number;
  /** At 230 words per minute, minimum 1 for non-empty bodies. */
  readingTimeMin: number;
  toc: TocEntry[];
  linkCount: number;
  externalLinkCount: number;
}

export function slugifyHeading(text: string): string {
  return (
    text
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "section"
  );
}

export function countWords(text: string): number {
  return text.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu)?.length ?? 0;
}

export function deriveContent(doc: PostDocument): DerivedContent {
  const paragraphs: string[] = [];
  const toc: TocEntry[] = [];
  const ids = new Map<string, number>();
  let linkCount = 0;
  let externalLinkCount = 0;

  const scanMarks = (nodes: InlineNode[] | undefined) => {
    for (const n of nodes ?? []) {
      if (n.type !== "text") continue;
      for (const m of n.marks ?? []) {
        if (m.type !== "link") continue;
        linkCount++;
        if (!m.attrs.href.startsWith("/")) externalLinkCount++;
      }
    }
  };

  const walk = (blocks: BlockNode[]) => {
    for (const block of blocks) {
      if (block.type === "paragraph" || block.type === "heading") {
        scanMarks(block.content);
        const text = inlineText(block.content).trim();
        if (text) paragraphs.push(text);
        if (block.type === "heading" && text) {
          const base = slugifyHeading(text);
          const seen = ids.get(base) ?? 0;
          ids.set(base, seen + 1);
          toc.push({ id: seen ? `${base}-${seen + 1}` : base, level: block.attrs.level, text });
        }
      } else if (block.type === "blockquote") {
        walk(block.content);
      } else {
        for (const item of block.content) walk(item.content);
      }
    }
  };
  walk(doc.content);

  const text = paragraphs.join("\n\n");
  const wordCount = countWords(text);
  return {
    text,
    wordCount,
    charCount: text.replace(/\s/g, "").length,
    readingTimeMin: wordCount === 0 ? 0 : Math.max(1, Math.round(wordCount / 230)),
    toc,
    linkCount,
    externalLinkCount,
  };
}
