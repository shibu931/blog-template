import { getSchema, type JSONContent } from "@tiptap/core";
import { Node as PmNode } from "@tiptap/pm/model";
import { describe, expect, it } from "vitest";
import {
  CODE_LANGUAGES,
  deriveContent,
  documentToPlainText,
  normalizeDocumentJson,
  plainTextToDocument,
  postDocumentSchema,
  type PostDocument,
} from "@/editor/document";
import { parseEmbedUrl } from "@/editor/embed";
import { createEditorExtensions } from "@/editor/extensions";
import { sanitizeHtmlBlock } from "@/editor/sanitize";
import { prepareDocument } from "@/editor/validate";

const text = (t: string, marks?: object[]) => ({ type: "text", text: t, ...(marks ? { marks } : {}) });
const p = (...content: object[]) => ({ type: "paragraph", content });

/** One document using every node and mark the schema allows. */
const FULL: PostDocument = {
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 2 }, content: [text("Intro")] },
    { type: "paragraph", attrs: { textAlign: "center" }, content: [text("Centered")] },
    p(
      text("bold", [{ type: "bold" }]),
      text(" italic", [{ type: "italic" }, { type: "underline" }, { type: "strike" }]),
      text(" code", [{ type: "code" }]),
      { type: "hardBreak" },
      text("link", [{ type: "link", attrs: { href: "https://example.com/a?b=1" } }]),
    ),
    { type: "blockquote", content: [p(text("Quoted"))] },
    { type: "bulletList", content: [{ type: "listItem", content: [p(text("One"))] }] },
    { type: "orderedList", attrs: { start: 3 }, content: [{ type: "listItem", content: [p(text("Three"))] }] },
    { type: "codeBlock", attrs: { language: "typescript" }, content: [{ type: "text", text: "const a = 1;" }] },
    { type: "horizontalRule" },
    { type: "callout", attrs: { tone: "warning" }, content: [p(text("Careful"))] },
    {
      type: "table",
      content: [
        { type: "tableRow", content: [{ type: "tableHeader", content: [p(text("H"))] }] },
        { type: "tableRow", content: [{ type: "tableCell", attrs: { colspan: 2 }, content: [p(text("C"))] }] },
      ],
    },
    { type: "embed", attrs: { provider: "youtube", id: "dQw4w9WgXcQ" } },
    { type: "htmlBlock", attrs: { html: "<p>Hi <strong>there</strong></p>" } },
  ],
} as PostDocument;

describe("editor schema ↔ validator", () => {
  const schema = getSchema(createEditorExtensions());

  it("accepts the full sample under both schemas", () => {
    expect(postDocumentSchema.safeParse(FULL).success).toBe(true);
    expect(() => PmNode.fromJSON(schema, FULL as JSONContent).check()).not.toThrow();
  });

  it("normalizes what ProseMirror emits (default attrs, link target/rel) back to the stored form", () => {
    const emitted = PmNode.fromJSON(schema, FULL as JSONContent).toJSON() as unknown;
    // Editors add attributes the stored form does not keep.
    expect(JSON.stringify(emitted)).toContain("colwidth");
    expect(normalizeDocumentJson(emitted)).toEqual(FULL);
  });

  it("strips default attributes and link extras, and is idempotent", () => {
    const raw = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          attrs: { textAlign: "left" },
          content: [
            {
              type: "text",
              text: "x",
              marks: [{ type: "link", attrs: { href: "/a", target: "_blank", rel: "noopener", class: null } }],
            },
          ],
        },
        { type: "paragraph", attrs: { textAlign: null }, content: [] },
        { type: "codeBlock", attrs: { language: null }, content: [] },
        {
          type: "orderedList",
          attrs: { start: 1, type: null },
          content: [{ type: "listItem", content: [{ type: "paragraph" }] }],
        },
      ],
    };
    const once = normalizeDocumentJson(raw);
    expect(once).toEqual({
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "x", marks: [{ type: "link", attrs: { href: "/a" } }] }] },
        { type: "paragraph" },
        { type: "codeBlock" },
        { type: "orderedList", content: [{ type: "listItem", content: [{ type: "paragraph" }] }] },
      ],
    });
    expect(normalizeDocumentJson(once)).toEqual(once);
    expect(postDocumentSchema.safeParse(once).success).toBe(true);
  });

  it("every code language the schema allows exists in the editor's schema", () => {
    for (const language of CODE_LANGUAGES) {
      const doc = {
        type: "doc",
        content: [{ type: "codeBlock", attrs: { language }, content: [{ type: "text", text: "x" }] }],
      };
      expect(postDocumentSchema.safeParse(doc).success).toBe(true);
      expect(() => PmNode.fromJSON(schema, doc as JSONContent).check()).not.toThrow();
    }
  });

  it("rejects what the schema does not know", () => {
    const bad = (node: object) => postDocumentSchema.safeParse({ type: "doc", content: [node] }).success;
    expect(bad({ type: "image", attrs: { src: "/x.png" } })).toBe(false);
    expect(bad({ type: "paragraph", content: [{ type: "text", text: "x", marks: [{ type: "highlight" }] }] })).toBe(
      false,
    );
    expect(bad({ type: "paragraph", attrs: { class: "x" } })).toBe(false);
    expect(bad({ type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "H1" }] })).toBe(false);
    expect(bad({ type: "codeBlock", attrs: { language: "brainfuck" } })).toBe(false);
    expect(bad({ type: "embed", attrs: { provider: "youtube", id: "short" } })).toBe(false);
    expect(bad({ type: "embed", attrs: { provider: "evil", id: "dQw4w9WgXcQ" } })).toBe(false);
    expect(bad({ type: "table", content: [] })).toBe(false);
  });

  it("accepts library images and rejects anything else shaped like an image", () => {
    const id = "a".repeat(24);
    const doc = {
      type: "doc",
      content: [{ type: "image", attrs: { mediaId: id, alt: "Alt", width: 800, height: 600 } }],
    };
    expect(postDocumentSchema.safeParse(doc).success).toBe(true);
    expect(() => PmNode.fromJSON(schema, doc as JSONContent).check()).not.toThrow();
    expect(deriveContent(doc as never).mediaIds).toEqual([id]);
    const bad = (attrs: object) =>
      postDocumentSchema.safeParse({ type: "doc", content: [{ type: "image", attrs }] }).success;
    expect(bad({ mediaId: "../../etc/passwd" })).toBe(false);
    expect(bad({ mediaId: id, src: "https://evil.example/x.png" })).toBe(false);
    expect(bad({ mediaId: id, width: 0 })).toBe(false);
  });

  it("derives the same fields from every node type", () => {
    const d = deriveContent(FULL);
    expect(d.toc).toEqual([{ id: "intro", level: 2, text: "Intro" }]);
    expect(d.linkCount).toBe(1);
    expect(d.externalLinkCount).toBe(1);
    expect(d.text).toContain("const a = 1;");
    expect(d.text).toContain("Careful");
    expect(d.text).toContain("C");
    expect(documentToPlainText(plainTextToDocument("a\n\n## b"))).toBe("a\n\n## b");
  });
});

describe("prepareDocument", () => {
  const withHtml = (html: string) => ({ type: "doc", content: [{ type: "htmlBlock", attrs: { html } }] });

  it("accepts editor output and returns the stored form", () => {
    const emitted = PmNode.fromJSON(getSchema(createEditorExtensions()), FULL as JSONContent).toJSON();
    expect(prepareDocument(emitted, { canHtmlBlock: true })).toEqual(FULL);
  });

  it("reports invalid documents on the doc field without leaking internals", () => {
    expect(() => prepareDocument({ type: "doc", content: [{ type: "script" }] }, { canHtmlBlock: true })).toThrowError(
      expect.objectContaining({ code: "VALIDATION", fieldErrors: { doc: [expect.any(String)] } }),
    );
    expect(() => prepareDocument("nope", { canHtmlBlock: true })).toThrow();
  });

  it("sanitizes html blocks on save and drops ones that sanitize to nothing", () => {
    const out = prepareDocument(
      {
        type: "doc",
        content: [
          { type: "htmlBlock", attrs: { html: '<p onclick="x()">ok</p><script>alert(1)</script>' } },
          { type: "htmlBlock", attrs: { html: "<script>alert(1)</script>" } },
        ],
      },
      { canHtmlBlock: true },
    );
    expect(out.content).toEqual([{ type: "htmlBlock", attrs: { html: "<p>ok</p>" } }]);
  });

  it("requires post.htmlBlock for new or changed html blocks, not for unchanged ones", () => {
    const doc = withHtml("<p>Hello</p>");
    expect(() => prepareDocument(doc, { canHtmlBlock: false })).toThrowError(
      expect.objectContaining({ code: "VALIDATION" }),
    );
    expect(prepareDocument(doc, { canHtmlBlock: false, existingHtml: ["<p>Hello</p>"] }).content).toHaveLength(1);
    expect(() =>
      prepareDocument(withHtml("<p>Changed</p>"), { canHtmlBlock: false, existingHtml: ["<p>Hello</p>"] }),
    ).toThrow();
    // A block that sanitizes to nothing needs no permission (nothing is stored).
    expect(prepareDocument(withHtml("<script>x</script>"), { canHtmlBlock: false }).content).toEqual([]);
  });
});

describe("html block sanitizer (XSS corpus)", () => {
  const corpus = [
    "<script>alert(1)</script>",
    "<img src=x onerror=alert(1)>",
    "<svg onload=alert(1)>",
    '<a href="javascript:alert(1)">x</a>',
    '<a href=" javascript:alert(1)">x</a>',
    '<a href="JaVaScRiPt:alert(1)">x</a>',
    '<a href="data:text/html;base64,PHNjcmlwdD4=">x</a>',
    '<a href="//evil.example">x</a>',
    '<iframe src="https://evil.example"></iframe>',
    '<object data="x"></object><embed src="x">',
    '<form action="https://evil.example"><input name=a></form>',
    '<p style="background:url(javascript:alert(1))">x</p>',
    "<style>*{display:none}</style>",
    '<div onmouseover="alert(1)">x</div>',
    '<math><mi xlink:href="javascript:alert(1)">x</mi></math>',
    '<meta http-equiv="refresh" content="0;url=https://evil.example">',
    '<base href="https://evil.example/">',
    '<noscript><p title="</noscript><img src=x onerror=alert(1)>"></noscript>',
  ];

  it.each(corpus)("neutralizes %s", (payload) => {
    const out = sanitizeHtmlBlock(payload).toLowerCase();
    expect(out).not.toMatch(/<\s*(script|iframe|object|embed|form|style|svg|math|meta|base|img|input)/);
    expect(out).not.toMatch(/\son\w+\s*=/);
    expect(out).not.toMatch(/javascript:|data:|style=|\/\/evil/);
  });

  it("keeps allowed markup and forces safe link attributes", () => {
    expect(
      sanitizeHtmlBlock(
        '<p>Hi <strong>you</strong> <a href="https://example.com" target="_blank" onclick="x">link</a></p>',
      ),
    ).toBe(
      '<p>Hi <strong>you</strong> <a href="https://example.com" rel="noopener noreferrer nofollow ugc">link</a></p>',
    );
    expect(sanitizeHtmlBlock("<table><tr><td colspan=2>x</td></tr></table>")).toContain('colspan="2"');
  });
});

describe("embed URLs", () => {
  it.each([
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "youtube", "dQw4w9WgXcQ"],
    ["https://youtu.be/dQw4w9WgXcQ?t=5", "youtube", "dQw4w9WgXcQ"],
    ["https://m.youtube.com/shorts/dQw4w9WgXcQ", "youtube", "dQw4w9WgXcQ"],
    ["https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ", "youtube", "dQw4w9WgXcQ"],
    ["https://vimeo.com/76979871", "vimeo", "76979871"],
    ["https://vimeo.com/channels/staffpicks/76979871", "vimeo", "76979871"],
    ["https://player.vimeo.com/video/76979871?h=abc", "vimeo", "76979871"],
  ])("parses %s", (url, provider, id) => {
    expect(parseEmbedUrl(url)).toEqual({ provider, id });
  });

  it.each([
    "https://evil.example/watch?v=dQw4w9WgXcQ",
    "https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ",
    "javascript:alert(1)",
    "https://www.youtube.com/watch?v=short",
    "https://vimeo.com/notanumber",
    "not a url",
  ])("rejects %s", (url) => {
    expect(parseEmbedUrl(url)).toBeNull();
  });
});
