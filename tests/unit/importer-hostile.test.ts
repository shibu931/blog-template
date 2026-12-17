import { describe, expect, it } from "vitest";
import { postDocumentSchema } from "@/editor/document";
import { prepareDocument } from "@/editor/validate";
import { blocksToDocument } from "@/modules/importer/extract/blocks";
import { collapseWrappers, maxDepth } from "@/modules/importer/extract/clean";
import { parseDocument } from "@/modules/importer/extract/dom";
import { extractStory } from "@/modules/importer/extract/pipeline";
import { STORY_PARAGRAPHS } from "../support/importer-pages";

/**
 * Hostile or broken pages: extraction must finish quickly, never throw, and produce a
 * document the editor accepts. Archived pages are untrusted input.
 */

const run = (html: string) =>
  extractStory({
    html,
    httpStatus: 200,
    originalUrl: "http://velvetnights.example/stories/x/",
    mode: "auto",
    extractMetadata: true,
    detectMultipart: true,
    integrityChecks: true,
  });

const story = STORY_PARAGRAPHS.map((p) => `<p>${p}</p>`).join("\n");
const page = (body: string) => `<!doctype html><html><head><title>Hostile</title></head><body>${body}</body></html>`;

function timed<T>(fn: () => T): { value: T; ms: number } {
  const start = performance.now();
  const value = fn();
  return { value, ms: performance.now() - start };
}

function acceptable(result: ReturnType<typeof run>) {
  const doc = blocksToDocument(result.blocks);
  expect(postDocumentSchema.safeParse(doc).success).toBe(true);
  expect(() => prepareDocument(doc, { canHtmlBlock: false })).not.toThrow();
}

describe("hostile pages", () => {
  it("survives very deep nesting", () => {
    const depth = 5000;
    const html = page(`${"<div>".repeat(depth)}${story}${"</div>".repeat(depth)}`);
    const { value, ms } = timed(() => run(html));
    expect(ms).toBeLessThan(10_000);
    acceptable(value);
  });

  it("stays fast when deep nesting cannot be collapsed", () => {
    const depth = 3000;
    const open = Array.from({ length: depth }, (_, i) => `<div class="l${i}">`).join("");
    const { value, ms } = timed(() => run(page(`${open}${story}${"</div>".repeat(depth)}`)));
    expect(ms).toBeLessThan(10_000);
    expect(value.stats.paragraphs).toBe(STORY_PARAGRAPHS.length);
    acceptable(value);
  });

  it("collapses wrapper chains without losing class names or text", () => {
    const doc = parseDocument(
      page(
        `<div><div><div class="storytext"><div><p>One</p><p>Two</p></div></div></div></div><span><span>x</span></span>`,
      ),
    );
    collapseWrappers(doc.body!);
    expect(doc.body!.innerHTML).toBe('<div class="storytext"><p>One</p><p>Two</p></div><span>x</span>');
    expect(maxDepth(doc.body!)).toBe(2);
  });

  it("survives a very large number of elements", () => {
    const noise = Array.from({ length: 20_000 }, (_, i) => `<span class="n${i}"><a href="/x${i}">x</a></span>`).join(
      "",
    );
    const html = page(`<div id="nav">${noise}</div><div class="storytext">${story}</div>`);
    const { value, ms } = timed(() => run(html));
    expect(ms).toBeLessThan(15_000);
    expect(value.stats.paragraphs).toBe(STORY_PARAGRAPHS.length);
    acceptable(value);
  });

  it("splits a single enormous paragraph into editor-sized text", () => {
    const words = Array.from({ length: 12_000 }, (_, i) => `word${i % 97}`).join(" ");
    const { value } = timed(() => run(page(`<div class="storytext"><p>${words}</p></div>`)));
    expect(value.stats.words).toBe(12_000);
    acceptable(value);
  });

  it("never runs scripts, styles or event handlers, and keeps text verbatim", () => {
    const html = page(`
      <script>throw new Error("ran")</script>
      <style>p { display: none }</style>
      <div class="storytext" onclick="alert(1)">
        <p onmouseover="alert(2)">${STORY_PARAGRAPHS[0]}</p>
        <p>&lt;script&gt;alert(3)&lt;/script&gt; is shown as text, as written.</p>
        ${story}
      </div>`);
    const value = run(html);
    const text = JSON.stringify(blocksToDocument(value.blocks));
    expect(text).not.toContain("onclick");
    expect(text).not.toContain("onmouseover");
    expect(text).not.toContain('throw new Error(\\"ran\\")');
    expect(text).toContain("<script>alert(3)</script> is shown as text, as written.");
    acceptable(value);
  });

  it("handles malformed markup and control characters", () => {
    const html = `<html><body><div class="storytext"><p>${STORY_PARAGRAPHS[0]}<b><i>unclosed\u0000 \u0007 tags<p>${STORY_PARAGRAPHS[1]}</div></span></table>${STORY_PARAGRAPHS[2]}`;
    const value = run(html);
    expect(value.pageKind).toBe("story");
    acceptable(value);
  });

  it("treats empty, binary-looking and huge-attribute pages as no story, without throwing", () => {
    for (const html of ["", "\u0000\u0001\u0002", page(`<div title="${"x".repeat(500_000)}"></div>`)]) {
      const value = run(html);
      expect(value.blocks.length === 0 || value.stats.words < 30).toBe(true);
    }
  });
});
