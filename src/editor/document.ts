import { z } from "zod";

/**
 * Post body document model (ARCHITECTURE.md §6.2). Pure and isomorphic.
 *
 * Bodies are stored as ProseMirror-compatible JSON, never HTML. The schema is closed:
 * unknown nodes, marks and attributes are rejected on save. `normalizeDocumentJson` first
 * strips what editors emit but that carries no information (default attributes, link
 * target/rel), so a document has exactly one stored form and its hash is stable.
 *
 * Schema version 2 (Phase 5) is a superset of version 1: every v1 document is valid.
 * Not here (later phases): images, figures, galleries (media, Phase 8), internal links
 * (Phase 7), footnotes, accordion, buttons.
 */
export const CONTENT_SCHEMA_VERSION = 2;

/** Media library ids are 24-character hex strings (MongoDB ObjectIds). */
export const MEDIA_ID_PATTERN = /^[a-f0-9]{24}$/;

const MAX_TEXT = 20_000;
const MAX_DEPTH = 12;
export const MAX_HTML_BLOCK_CHARS = 20_000;
export const CODE_LANGUAGES = [
  "text",
  "typescript",
  "javascript",
  "tsx",
  "jsx",
  "json",
  "bash",
  "html",
  "css",
  "python",
  "sql",
  "yaml",
  "markdown",
  "diff",
  "go",
  "rust",
  "java",
  "c",
  "cpp",
  "csharp",
  "php",
  "ruby",
] as const;
export type CodeLanguage = (typeof CODE_LANGUAGES)[number];
export const CALLOUT_TONES = ["info", "success", "warning", "danger"] as const;
export type CalloutTone = (typeof CALLOUT_TONES)[number];
export const EMBED_PROVIDERS = ["youtube", "vimeo"] as const;
export type EmbedProvider = (typeof EMBED_PROVIDERS)[number];
export const TEXT_ALIGNMENTS = ["left", "center", "right", "justify"] as const;
export type TextAlignment = Exclude<(typeof TEXT_ALIGNMENTS)[number], "left">;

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
  z.object({ type: z.literal("underline") }).strict(),
  z.object({ type: z.literal("strike") }).strict(),
  z.object({ type: z.literal("code") }).strict(),
  z.object({ type: z.literal("link"), attrs: z.object({ href: safeHref }).strict() }).strict(),
]);

export type Mark = z.infer<typeof markSchema>;

export type InlineNode = { type: "text"; text: string; marks?: Mark[] } | { type: "hardBreak" };
type Align = { textAlign?: TextAlignment };
export type BlockNode =
  | { type: "paragraph"; attrs?: Align; content?: InlineNode[] }
  | { type: "heading"; attrs: { level: 2 | 3 | 4; textAlign?: TextAlignment }; content?: InlineNode[] }
  | { type: "blockquote"; content: BlockNode[] }
  | { type: "bulletList"; content: ListItem[] }
  | { type: "orderedList"; attrs?: { start?: number }; content: ListItem[] }
  | { type: "codeBlock"; attrs?: { language?: CodeLanguage }; content?: { type: "text"; text: string }[] }
  | { type: "horizontalRule" }
  | { type: "callout"; attrs?: { tone?: Exclude<CalloutTone, "info"> }; content: BlockNode[] }
  | { type: "table"; content: TableRow[] }
  | { type: "embed"; attrs: { provider: EmbedProvider; id: string; title?: string } }
  | { type: "image"; attrs: ImageAttrs }
  | { type: "htmlBlock"; attrs: { html: string } };
export interface ImageAttrs {
  mediaId: string;
  alt?: string;
  caption?: string;
  width?: number;
  height?: number;
}
export type ListItem = { type: "listItem"; content: BlockNode[] };
export type TableRow = { type: "tableRow"; content: TableCell[] };
export type TableCell = {
  type: "tableCell" | "tableHeader";
  attrs?: { colspan?: number; rowspan?: number; colwidth?: number[] };
  content: BlockNode[];
};
export interface PostDocument {
  type: "doc";
  content: BlockNode[];
}

const inlineSchema: z.ZodType<InlineNode> = z.discriminatedUnion("type", [
  z
    .object({
      type: z.literal("text"),
      text: z.string().min(1).max(MAX_TEXT),
      marks: z.array(markSchema).max(6).optional(),
    })
    .strict(),
  z.object({ type: z.literal("hardBreak") }).strict(),
]);

const alignAttrs = z.object({ textAlign: z.enum(["center", "right", "justify"]).optional() }).strict();
const cellSize = z.number().int().min(1).max(20);

const listItemSchema: z.ZodType<ListItem> = z.lazy(() =>
  z.object({ type: z.literal("listItem"), content: z.array(blockSchema).min(1).max(50) }).strict(),
);

const tableCellSchema: z.ZodType<TableCell> = z.lazy(() =>
  z
    .object({
      type: z.enum(["tableCell", "tableHeader"]),
      attrs: z
        .object({
          colspan: cellSize.optional(),
          rowspan: cellSize.optional(),
          colwidth: z.array(z.number().int().min(10).max(2000)).max(20).optional(),
        })
        .strict()
        .optional(),
      content: z.array(blockSchema).min(1).max(20),
    })
    .strict(),
);

const tableRowSchema: z.ZodType<TableRow> = z.lazy(() =>
  z.object({ type: z.literal("tableRow"), content: z.array(tableCellSchema).min(1).max(20) }).strict(),
);

const imageAttrs = z
  .object({
    mediaId: z.string().regex(MEDIA_ID_PATTERN),
    alt: z.string().max(300).optional(),
    caption: z.string().max(300).optional(),
    width: z.number().int().min(1).max(20000).optional(),
    height: z.number().int().min(1).max(20000).optional(),
  })
  .strict();

const embedAttrs = z
  .object({
    provider: z.enum(EMBED_PROVIDERS),
    id: z.string().max(16),
    title: z.string().max(120).optional(),
  })
  .strict()
  .superRefine((a, ctx) => {
    const ok = a.provider === "youtube" ? /^[A-Za-z0-9_-]{11}$/.test(a.id) : /^\d{1,12}$/.test(a.id);
    if (!ok) ctx.addIssue({ code: "custom", path: ["id"], message: "Invalid video id." });
  });

const blockSchema: z.ZodType<BlockNode> = z.lazy(() =>
  z.discriminatedUnion("type", [
    z
      .object({
        type: z.literal("paragraph"),
        attrs: alignAttrs.optional(),
        content: z.array(inlineSchema).max(500).optional(),
      })
      .strict(),
    z
      .object({
        type: z.literal("heading"),
        attrs: z
          .object({
            level: z.union([z.literal(2), z.literal(3), z.literal(4)]),
            textAlign: z.enum(["center", "right", "justify"]).optional(),
          })
          .strict(),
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
    z
      .object({
        type: z.literal("codeBlock"),
        attrs: z
          .object({ language: z.enum(CODE_LANGUAGES).optional() })
          .strict()
          .optional(),
        content: z
          .array(z.object({ type: z.literal("text"), text: z.string().min(1).max(MAX_TEXT) }).strict())
          .max(1)
          .optional(),
      })
      .strict(),
    z.object({ type: z.literal("horizontalRule") }).strict(),
    z
      .object({
        type: z.literal("callout"),
        attrs: z
          .object({ tone: z.enum(["success", "warning", "danger"]).optional() })
          .strict()
          .optional(),
        content: z.array(blockSchema).min(1).max(50),
      })
      .strict(),
    z.object({ type: z.literal("table"), content: z.array(tableRowSchema).min(1).max(100) }).strict(),
    z.object({ type: z.literal("embed"), attrs: embedAttrs }).strict(),
    z.object({ type: z.literal("image"), attrs: imageAttrs }).strict(),
    z
      .object({
        type: z.literal("htmlBlock"),
        attrs: z.object({ html: z.string().min(1).max(MAX_HTML_BLOCK_CHARS) }).strict(),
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

/** Strict validator for the stored form (see `normalizeDocumentJson` for editor output). */
export const postDocumentSchema: z.ZodType<PostDocument> = z
  .object({ type: z.literal("doc"), content: z.array(blockSchema).max(2000) })
  .strict()
  .refine((doc) => depth(doc) <= MAX_DEPTH, "The document is nested too deeply.")
  .refine((doc) => JSON.stringify(doc).length <= 1_000_000, "The document is too large (1 MB max).");

export const EMPTY_DOCUMENT: PostDocument = { type: "doc", content: [] };

// ---------------------------------------------------------------------------------------
// Normalization (editor JSON → stored form)
// ---------------------------------------------------------------------------------------

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

/** Attribute values that equal the node's default are not stored. */
const DEFAULT_ATTRS: Record<string, Record<string, unknown>> = {
  paragraph: { textAlign: "left" },
  heading: { textAlign: "left" },
  orderedList: { start: 1 },
  callout: { tone: "info" },
  codeBlock: { language: "text" },
  tableCell: { colspan: 1, rowspan: 1 },
  tableHeader: { colspan: 1, rowspan: 1 },
};

function normalizeAttrs(type: string, attrs: unknown): Json | undefined {
  if (!isObject(attrs)) return undefined;
  const defaults = DEFAULT_ATTRS[type] ?? {};
  const out: Json = {};
  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === undefined) continue;
    if (key in defaults && defaults[key] === value) continue;
    out[key] = value;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function normalizeMark(mark: unknown): unknown {
  if (!isObject(mark) || mark.type !== "link" || !isObject(mark.attrs)) return mark;
  // target, rel and class are decided at render time, not stored.
  return { type: "link", attrs: { href: mark.attrs.href } };
}

const EMPTYABLE = new Set(["paragraph", "heading", "codeBlock"]);

function normalizeNode(node: unknown): unknown {
  if (!isObject(node)) return node;
  const out: Json = { ...node };
  const type = typeof node.type === "string" ? node.type : "";
  const attrs = normalizeAttrs(type, node.attrs);
  if (attrs) out.attrs = attrs;
  else delete out.attrs;
  if (Array.isArray(node.content)) {
    const content = node.content.map(normalizeNode);
    if (content.length === 0 && EMPTYABLE.has(type)) delete out.content;
    else out.content = content;
  }
  if (Array.isArray(node.marks)) {
    const marks = node.marks.map(normalizeMark).sort((a, b) => markRank(a) - markRank(b));
    // ProseMirror orders marks by schema rank, which depends on extension order: store one fixed order.
    const unique = marks.filter((m, i) => i === 0 || markRank(m) !== markRank(marks[i - 1]));
    if (unique.length > 0) out.marks = unique;
    else delete out.marks;
  }
  return out;
}

const MARK_ORDER = ["bold", "italic", "underline", "strike", "code", "link"];
function markRank(mark: unknown): number {
  const i = isObject(mark) ? MARK_ORDER.indexOf(String(mark.type)) : -1;
  return i === -1 ? MARK_ORDER.length : i;
}

/**
 * Canonical form of what an editor produced: default attributes and nulls removed, empty
 * content arrays dropped, link marks reduced to `href`. Idempotent; never adds data and
 * never repairs invalid structure (validation decides that).
 */
export function normalizeDocumentJson(raw: unknown): unknown {
  const doc = normalizeNode(raw);
  // An editor always holds at least one block: a lone empty paragraph is an empty document.
  if (isObject(doc) && Array.isArray(doc.content) && doc.content.length === 1) {
    const only = doc.content[0];
    if (isObject(only) && only.type === "paragraph" && only.content === undefined && only.attrs === undefined) {
      return { ...doc, content: [] };
    }
  }
  return doc;
}

// ---------------------------------------------------------------------------------------
// Plain-text body (scripts, imports and the legacy `body` input)
// ---------------------------------------------------------------------------------------

const HEADING = /^(#{2,4})\s+(.+)$/;

/**
 * Converts plain text into a document:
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

/** Plain text of one block tree, blocks separated by blank lines. */
function blocksToText(blocks: BlockNode[], out: string[]): void {
  for (const block of blocks) {
    switch (block.type) {
      case "paragraph":
        out.push(inlineText(block.content, "\n"));
        break;
      case "heading":
        out.push(`${"#".repeat(block.attrs.level)} ${inlineText(block.content)}`);
        break;
      case "blockquote":
      case "callout":
        blocksToText(block.content, out);
        break;
      case "bulletList":
      case "orderedList":
        for (const item of block.content) blocksToText(item.content, out);
        break;
      case "codeBlock":
        out.push((block.content ?? []).map((n) => n.text).join(""));
        break;
      case "table":
        for (const row of block.content) for (const cell of row.content) blocksToText(cell.content, out);
        break;
      case "image":
        if (block.attrs.caption) out.push(block.attrs.caption);
        break;
      case "horizontalRule":
      case "embed":
      case "htmlBlock":
        break;
    }
  }
}

/** Inverse of `plainTextToDocument` for the plain-text view (formatting is dropped). */
export function documentToPlainText(doc: PostDocument): string {
  const out: string[] = [];
  blocksToText(doc.content, out);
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
  /** Distinct media library ids used by image blocks, in document order. */
  mediaIds: string[];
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
  const mediaIds = new Set<string>();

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
      switch (block.type) {
        case "paragraph":
        case "heading": {
          scanMarks(block.content);
          const text = inlineText(block.content).trim();
          if (text) paragraphs.push(text);
          if (block.type === "heading" && text) {
            const base = slugifyHeading(text);
            const seen = ids.get(base) ?? 0;
            ids.set(base, seen + 1);
            toc.push({ id: seen ? `${base}-${seen + 1}` : base, level: block.attrs.level, text });
          }
          break;
        }
        case "blockquote":
        case "callout":
          walk(block.content);
          break;
        case "bulletList":
        case "orderedList":
          for (const item of block.content) walk(item.content);
          break;
        case "table":
          for (const row of block.content) for (const cell of row.content) walk(cell.content);
          break;
        case "codeBlock": {
          const code = (block.content ?? [])
            .map((n) => n.text)
            .join("")
            .trim();
          if (code) paragraphs.push(code);
          break;
        }
        case "image":
          mediaIds.add(block.attrs.mediaId);
          break;
        case "horizontalRule":
        case "embed":
        case "htmlBlock":
          break;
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
    mediaIds: [...mediaIds],
  };
}

/** The `html` of every `htmlBlock` in the document, for permission checks on changed blocks. */
export function collectHtmlBlocks(doc: PostDocument): string[] {
  const found: string[] = [];
  const walk = (blocks: BlockNode[]) => {
    for (const block of blocks) {
      if (block.type === "htmlBlock") found.push(block.attrs.html);
      else if (block.type === "blockquote" || block.type === "callout") walk(block.content);
      else if (block.type === "bulletList" || block.type === "orderedList")
        for (const i of block.content) walk(i.content);
      else if (block.type === "table") for (const r of block.content) for (const c of r.content) walk(c.content);
    }
  };
  walk(doc.content);
  return found;
}
