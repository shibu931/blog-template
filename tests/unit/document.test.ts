import { describe, expect, it } from "vitest";
import {
  countWords,
  deriveContent,
  documentToPlainText,
  plainTextToDocument,
  postDocumentSchema,
} from "@/editor/document";
import { slugify, slugSchema, uniqueSlug } from "@/lib/slug";

describe("plain-text body conversion", () => {
  it("builds paragraphs, line breaks and headings", () => {
    const doc = plainTextToDocument("Intro line\nsecond line\n\n## Section\nBody\n\n#### Deep");
    expect(doc.content).toEqual([
      {
        type: "paragraph",
        content: [{ type: "text", text: "Intro line" }, { type: "hardBreak" }, { type: "text", text: "second line" }],
      },
      { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Section" }] },
      { type: "paragraph", content: [{ type: "text", text: "Body" }] },
      { type: "heading", attrs: { level: 4 }, content: [{ type: "text", text: "Deep" }] },
    ]);
    expect(postDocumentSchema.safeParse(doc).success).toBe(true);
  });

  it("treats # and ##### as text (levels 2–4 only)", () => {
    const doc = plainTextToDocument("# Title\n\n##### Five");
    expect(doc.content.every((b) => b.type === "paragraph")).toBe(true);
  });

  it("round-trips through documentToPlainText (stable saves create no revision)", () => {
    const text = "First\nline two\n\n## Heading\n\nLast";
    const doc = plainTextToDocument(text);
    expect(documentToPlainText(doc)).toBe(text);
    expect(plainTextToDocument(documentToPlainText(doc))).toEqual(doc);
  });

  it("normalizes CRLF and drops empty input", () => {
    expect(plainTextToDocument("a\r\n\r\nb").content).toHaveLength(2);
    expect(plainTextToDocument("   \n\n  ").content).toEqual([]);
  });
});

describe("document schema", () => {
  it("rejects unsafe link targets", () => {
    const withLink = (href: string) => ({
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "x", marks: [{ type: "link", attrs: { href } }] }] },
      ],
    });
    expect(postDocumentSchema.safeParse(withLink("https://example.com")).success).toBe(true);
    expect(postDocumentSchema.safeParse(withLink("/content/other")).success).toBe(true);
    expect(postDocumentSchema.safeParse(withLink("mailto:a@example.com")).success).toBe(true);
    expect(postDocumentSchema.safeParse(withLink("javascript:alert(1)")).success).toBe(false);
    expect(postDocumentSchema.safeParse(withLink("//evil.example")).success).toBe(false);
    expect(postDocumentSchema.safeParse(withLink("data:text/html,x")).success).toBe(false);
  });

  it("rejects unknown nodes and attributes", () => {
    expect(postDocumentSchema.safeParse({ type: "doc", content: [{ type: "html", html: "<script>" }] }).success).toBe(
      false,
    );
    expect(
      postDocumentSchema.safeParse({ type: "doc", content: [{ type: "paragraph", attrs: { onclick: "x" } }] }).success,
    ).toBe(false);
  });
});

describe("derived content", () => {
  it("counts words, reading time, links and builds a de-duplicated table of contents", () => {
    const doc = plainTextToDocument(`## Intro\n\n${"word ".repeat(460)}\n\n## Intro\n\n### Café crème`);
    const d = deriveContent(doc);
    expect(d.wordCount).toBe(460 + 1 + 1 + 2);
    expect(d.readingTimeMin).toBe(2);
    expect(d.toc).toEqual([
      { id: "intro", level: 2, text: "Intro" },
      { id: "intro-2", level: 2, text: "Intro" },
      { id: "cafe-creme", level: 3, text: "Café crème" },
    ]);
    expect(deriveContent(plainTextToDocument("")).readingTimeMin).toBe(0);
    expect(deriveContent(plainTextToDocument("one")).readingTimeMin).toBe(1);
  });

  it("counts words with apostrophes and hyphens as one", () => {
    // It's · a · well-known · fact · 42 · times
    expect(countWords("It's a well-known fact — 42 times.")).toBe(6);
  });
});

describe("slugs", () => {
  it("slugifies titles", () => {
    expect(slugify("Hello, World!")).toBe("hello-world");
    expect(slugify("Crème brûlée & tea")).toBe("creme-brulee-and-tea");
    expect(slugify("  --  ")).toBe("");
    expect(slugify("a".repeat(100)).length).toBe(80);
  });

  it("validates explicit slugs", () => {
    expect(slugSchema.safeParse("Good-Slug").data).toBe("good-slug");
    expect(slugSchema.safeParse("bad slug").success).toBe(false);
    expect(slugSchema.safeParse("double--hyphen").success).toBe(false);
    expect(slugSchema.safeParse("-edge").success).toBe(false);
  });

  it("finds the next free slug", async () => {
    const taken = new Set(["post", "post-2"]);
    expect(await uniqueSlug("post", async (s) => taken.has(s))).toBe("post-3");
    expect(await uniqueSlug("", async () => false)).toBe("untitled");
  });
});
