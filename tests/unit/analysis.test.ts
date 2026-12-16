import { describe, expect, it } from "vitest";
import { analyzeDocument } from "@/editor/analysis";
import { localAssistant } from "@/editor/assistant";
import type { PostDocument } from "@/editor/document";

const para = (text: string) => ({ type: "paragraph" as const, content: [{ type: "text" as const, text }] });
const base = {
  title: "A reasonably long and descriptive post title",
  excerpt: "",
  seo: { title: "", description: "", focusKeyword: "" },
  hasCategory: true,
  tagCount: 1,
};
const level = (r: ReturnType<typeof analyzeDocument>, id: string) => r.checks.find((c) => c.id === id)?.level;

describe("analyzeDocument", () => {
  it("flags an empty post", () => {
    const r = analyzeDocument({ ...base, doc: { type: "doc", content: [] } });
    expect(level(r, "empty")).toBe("error");
    expect(r.wordCount).toBe(0);
  });

  it("warns about skipped heading levels and missing excerpt, category and tags", () => {
    const doc: PostDocument = {
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "One" }] },
        { type: "heading", attrs: { level: 4 }, content: [{ type: "text", text: "Skipped" }] },
        para("Some words here."),
      ],
    };
    const r = analyzeDocument({ ...base, doc, hasCategory: false, tagCount: 0 });
    expect(level(r, "heading-order")).toBe("warn");
    expect(level(r, "excerpt")).toBe("warn");
    expect(level(r, "category")).toBe("warn");
    expect(level(r, "tags")).toBe("warn");
  });

  it("checks the focus keyword against title and body", () => {
    const doc: PostDocument = { type: "doc", content: [para("Nothing relevant in this text.")] };
    const miss = analyzeDocument({ ...base, doc, seo: { title: "", description: "", focusKeyword: "gardening" } });
    expect(level(miss, "kw-title")).toBe("warn");
    expect(level(miss, "kw-body")).toBe("warn");
    const hit = analyzeDocument({
      ...base,
      title: "Gardening for everyone, a complete guide",
      doc: { type: "doc", content: [para("Gardening is fun.")] },
      seo: { title: "", description: "", focusKeyword: "gardening" },
    });
    expect(level(hit, "kw")).toBe("ok");
  });
});

describe("localAssistant", () => {
  it("scores simple text as easier than dense text", () => {
    const simple = localAssistant.readability("The cat sat on the mat. The dog ran to the park. It was fun.");
    const dense = localAssistant.readability(
      "Notwithstanding considerable organizational complexity, institutional responsibilities necessitate comprehensive administrative coordination.",
    );
    expect(simple.score).toBeGreaterThan(dense.score);
    expect(simple.sentences).toBe(3);
  });

  it("returns nothing for empty text and ranks repeated non-stop words", () => {
    expect(localAssistant.readability("").label).toBe("No text");
    const { keywords } = localAssistant.keywords("garden garden garden soil soil the the the the plant");
    expect(keywords.map((k) => k.word)).toEqual(["garden", "soil"]);
  });

  it("is honest about what it cannot do", () => {
    expect(localAssistant.supports("grammar")).toBe(false);
    expect(localAssistant.supports("readability")).toBe(true);
  });
});
