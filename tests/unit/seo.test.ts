import { describe, expect, it } from "vitest";
import { absoluteUrl, articleMetadata, listingMetadata, type ArticleMeta } from "@/lib/seo";

const site = { name: "Field Notes", description: "Notes from the field." };
const base = "https://example.com";

const post = (over: Partial<ArticleMeta> = {}): ArticleMeta => ({
  path: "/content/birds",
  title: "Birds",
  subtitle: "",
  excerpt: "All about birds.",
  seo: { title: "", description: "", canonicalUrl: "", noindex: false },
  visibility: "public",
  author: { name: "Erin" },
  tags: [{ name: "Nature" }],
  publishedAt: "2026-01-02T03:04:05.000Z",
  updatedAt: "2026-02-03T04:05:06.000Z",
  ...over,
});

describe("article metadata (spec 10)", () => {
  it("builds title, description, canonical and Open Graph from the post", () => {
    const m = articleMetadata(post(), site, base);
    expect(m.title).toBe("Birds");
    expect(m.description).toBe("All about birds.");
    expect(m.alternates?.canonical).toBe("https://example.com/content/birds");
    expect(m.robots).toBeUndefined();
    expect(m.openGraph).toMatchObject({
      type: "article",
      url: "https://example.com/content/birds",
      siteName: "Field Notes",
      publishedTime: "2026-01-02T03:04:05.000Z",
      modifiedTime: "2026-02-03T04:05:06.000Z",
      authors: ["Erin"],
      tags: ["Nature"],
    });
    expect(m.twitter).toMatchObject({ card: "summary", title: "Birds" });
  });

  it("prefers explicit SEO fields and a canonical URL", () => {
    const m = articleMetadata(
      post({
        seo: { title: "Custom", description: "Custom text", canonicalUrl: "https://orig.example/a", noindex: false },
      }),
      site,
      base,
    );
    expect(m.title).toBe("Custom");
    expect(m.description).toBe("Custom text");
    expect(m.alternates?.canonical).toBe("https://orig.example/a");
  });

  it("falls back from SEO description to excerpt, subtitle and site description, and clips to 160", () => {
    expect(articleMetadata(post({ excerpt: "", subtitle: "Sub" }), site, base).description).toBe("Sub");
    expect(articleMetadata(post({ excerpt: "", subtitle: "" }), site, base).description).toBe(site.description);
    const long = articleMetadata(post({ excerpt: "x".repeat(300) }), site, base).description ?? "";
    expect(long.length).toBeLessThanOrEqual(160);
    expect(long.endsWith("…")).toBe(true);
  });

  it("keeps noindex posts and non-public visibility out of search results", () => {
    expect(
      articleMetadata(post({ seo: { title: "", description: "", canonicalUrl: "", noindex: true } }), site, base)
        .robots,
    ).toEqual({
      index: false,
      follow: true,
    });
    expect(articleMetadata(post({ visibility: "members" }), site, base).robots).toEqual({ index: false, follow: true });
    expect(articleMetadata(post({ visibility: "unlisted" }), site, base).robots).toEqual({
      index: false,
      follow: true,
    });
  });
});

describe("listing metadata and urls", () => {
  it("noindexes paginated or empty listings only when asked", () => {
    expect(listingMetadata({ title: "Tech", path: "/category/tech" }, site, base).robots).toBeUndefined();
    expect(listingMetadata({ title: "Tech", path: "/category/tech", noindex: true }, site, base).robots).toEqual({
      index: false,
      follow: true,
    });
    expect(listingMetadata({ title: "Tech", path: "/category/tech" }, site, base).alternates?.canonical).toBe(
      "https://example.com/category/tech",
    );
  });

  it("joins base and path without double slashes", () => {
    expect(absoluteUrl("https://example.com/", "/a")).toBe("https://example.com/a");
    expect(absoluteUrl("https://example.com", "a")).toBe("https://example.com/a");
  });
});
