import { describe, expect, it } from "vitest";
import { defaultAttribution, excerptFrom, suggestCategory } from "@/modules/importer/shared";

const cats = [
  { id: "a", breadcrumb: ["Romance"] },
  { id: "b", breadcrumb: ["Romance", "Reunion"] },
  { id: "c", breadcrumb: ["Drama", "Reunion"] },
  { id: "d", breadcrumb: ["Sci-Fi & Fantasy"] },
];
const meta = (category: string | null, subcategory: string | null = null) => ({ category, subcategory });

describe("suggestCategory", () => {
  it("prefers the subcategory under the matching parent", () => {
    expect(suggestCategory(meta("romance", "REUNION"), cats)?.id).toBe("b");
    expect(suggestCategory(meta("Drama", "Reunion"), cats)?.id).toBe("c");
  });
  it("falls back to the subcategory alone, then the category", () => {
    expect(suggestCategory(meta("Unknown", "Reunion"), cats)?.id).toBe("b");
    expect(suggestCategory(meta("Romance", "Nope"), cats)?.id).toBe("a");
  });
  it("ignores punctuation, accents and '&' versus 'and'", () => {
    expect(suggestCategory(meta("Sci-Fi and Fantasy"), cats)?.id).toBe("d");
    expect(suggestCategory(meta("Románce"), cats)?.id).toBe("a");
  });
  it("suggests nothing without a match", () => {
    expect(suggestCategory(meta("Horror"), cats)).toBeNull();
    expect(suggestCategory(meta(null), cats)).toBeNull();
    expect(suggestCategory(null, cats)).toBeNull();
  });
});

describe("defaultAttribution", () => {
  const source = { originalHost: "velvetnights.example" } as never;
  it("names the author, site and date when known", () => {
    expect(
      defaultAttribution({
        metadata: { author: "Velvet Rose", publishedAt: "2014-06-02T20:15:00Z" } as never,
        source,
      }),
    ).toBe("Originally published by Velvet Rose on velvetnights.example, 2 June 2014.");
  });
  it("leaves out what is unknown", () => {
    expect(defaultAttribution({ metadata: { author: null, publishedAt: null } as never, source })).toBe(
      "Originally published on velvetnights.example.",
    );
    expect(defaultAttribution({ metadata: null, source: null })).toBe("");
  });
});

describe("excerptFrom", () => {
  it("keeps short descriptions and collapses whitespace", () => {
    expect(excerptFrom("  One\n two  ")).toBe("One two");
    expect(excerptFrom(null)).toBe("");
  });
  it("cuts long ones at a word boundary within 400 characters", () => {
    const long = "word ".repeat(200);
    const out = excerptFrom(long);
    expect(out.length).toBeLessThanOrEqual(400);
    expect(out.endsWith("word…")).toBe(true);
  });
});
