import { describe, expect, it } from "vitest";
import {
  articleJsonLd,
  breadcrumbJsonLd,
  faqJsonLd,
  organizationJsonLd,
  personJsonLd,
  serializeJsonLd,
} from "@/lib/jsonld";
import { buildSitemapIndexXml, buildSitemapXml, chunkCount, SITEMAP_CHUNK } from "@/lib/sitemap";
import { isBlockedIp } from "@/server/ssrf";
import { evaluateHealth, healthScore, internalPath, rankLinkSuggestions, type HealthFacts } from "@/modules/seo/health";
import { planRedirect } from "@/modules/redirects/rules";

const BASE = "https://example.com";
const org = { name: "Example", description: "A blog", sameAs: ["https://example.org/me"] };

describe("structured data", () => {
  it("builds a BlogPosting with absolute URLs and no private fields", () => {
    const ld = articleJsonLd(
      {
        path: "/content/hello",
        title: "Hello",
        description: "Hi there",
        author: { name: "Ana", slug: "ana" },
        tags: [{ name: "bread" }],
        featuredImage: { id: "abc", width: 800, height: 600 },
        wordCount: 500,
        publishedAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-02T00:00:00.000Z",
        membersOnly: true,
      },
      org,
      BASE,
    );
    expect(ld["@type"]).toBe("BlogPosting");
    expect(ld.mainEntityOfPage).toEqual({ "@type": "WebPage", "@id": "https://example.com/content/hello" });
    expect(ld.image).toEqual(["https://example.com/media/abc/1920"]);
    expect((ld.author as { url: string }).url).toBe("https://example.com/author/ana");
    expect(ld.isAccessibleForFree).toBe(false);
  });

  it("numbers breadcrumb items and builds organization and person data", () => {
    const b = breadcrumbJsonLd(
      [
        { name: "Home", path: "/" },
        { name: "Post", path: "/content/x" },
      ],
      BASE,
    );
    expect((b.itemListElement as { position: number }[]).map((i) => i.position)).toEqual([1, 2]);
    expect(organizationJsonLd(org, BASE).sameAs).toEqual(org.sameAs);
    expect(personJsonLd({ name: "Ana", slug: "ana" }, BASE).url).toBe("https://example.com/author/ana");
  });

  it("emits FAQ data only for real question/answer pairs", () => {
    expect(faqJsonLd([])).toBeNull();
    expect(faqJsonLd([{ question: " ", answer: "x" }])).toBeNull();
    expect(faqJsonLd([{ question: "Why?", answer: "Because." }])?.["@type"]).toBe("FAQPage");
  });

  it("cannot be used to close the script tag", () => {
    const out = serializeJsonLd({ name: "</script><script>alert(1)</script>" });
    expect(out).not.toContain("</script>");
    expect(JSON.parse(out).name).toBe("</script><script>alert(1)</script>");
  });
});

describe("sitemap XML", () => {
  it("escapes URLs and formats dates", () => {
    const xml = buildSitemapXml([
      { url: "https://example.com/a?x=1&y=<2>", lastModified: new Date("2026-01-01T00:00:00Z") },
    ]);
    expect(xml).toContain("https://example.com/a?x=1&amp;y=&lt;2&gt;");
    expect(xml).toContain("<lastmod>2026-01-01T00:00:00.000Z</lastmod>");
  });

  it("chunks posts after the site-pages chunk and lists every chunk in the index", () => {
    expect(chunkCount(0)).toBe(1);
    expect(chunkCount(1)).toBe(2);
    expect(chunkCount(SITEMAP_CHUNK)).toBe(2);
    expect(chunkCount(SITEMAP_CHUNK + 1)).toBe(3);
    const index = buildSitemapIndexXml([{ url: `${BASE}/sitemaps/0.xml` }, { url: `${BASE}/sitemaps/1.xml` }]);
    expect(index.match(/<sitemap>/g)).toHaveLength(2);
  });
});

describe("SSRF guard", () => {
  it.each([
    "127.0.0.1",
    "10.1.2.3",
    "172.16.0.1",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "::1",
    "::",
    "fe80::1",
    "fd00::1",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "not-an-ip",
  ])("blocks %s", (ip) => expect(isBlockedIp(ip)).toBe(true));
  it.each(["8.8.8.8", "93.184.216.34", "2606:4700:4700::1111"])("allows %s", (ip) =>
    expect(isBlockedIp(ip)).toBe(false),
  );
});

const facts = (over: Partial<HealthFacts> = {}): HealthFacts => ({
  title: "A fine title",
  excerpt: "x".repeat(100),
  seoTitle: "",
  seoDescription: "",
  noindex: false,
  visibility: "public",
  wordCount: 800,
  hasFeaturedImage: true,
  featuredAlt: true,
  internalLinks: 2,
  inboundLinks: 1,
  brokenLinks: 0,
  duplicateTitleCount: 0,
  ...over,
});

describe("SEO health rules", () => {
  it("passes a healthy article with a perfect score", () => {
    const issues = evaluateHealth(facts());
    expect(issues).toEqual([]);
    expect(healthScore(issues)).toBe(100);
  });

  it("reports each problem with a stable code", () => {
    const codes = (over: Partial<HealthFacts>) => evaluateHealth(facts(over)).map((i) => i.code);
    expect(codes({ excerpt: "", seoDescription: "" })).toContain("no-description");
    expect(codes({ excerpt: "short" })).toContain("short-description");
    expect(codes({ seoDescription: "y".repeat(200) })).toContain("long-description");
    expect(codes({ title: "t".repeat(80) })).toContain("long-title");
    expect(codes({ wordCount: 50 })).toContain("thin-content");
    expect(codes({ featuredAlt: false })).toContain("image-no-alt");
    expect(codes({ inboundLinks: 0 })).toContain("orphan");
    expect(codes({ brokenLinks: 2 })).toContain("broken-links");
    expect(codes({ duplicateTitleCount: 1 })).toContain("duplicate-title");
    expect(codes({ noindex: true })).toContain("noindex");
  });

  it("scores errors below warnings below notes, never below zero", () => {
    expect(healthScore([{ code: "a", severity: "error", message: "" }])).toBe(80);
    expect(
      healthScore(Array.from({ length: 10 }, () => ({ code: "a", severity: "error" as const, message: "" }))),
    ).toBe(0);
  });
});

describe("internal link detection and suggestions", () => {
  it("recognises same-site links only", () => {
    expect(internalPath("/content/a/", BASE)).toBe("/content/a");
    expect(internalPath("https://example.com/content/a?x=1#y", BASE)).toBe("/content/a");
    expect(internalPath("https://other.com/content/a", BASE)).toBeNull();
    expect(internalPath("//other.com/x", BASE)).toBeNull();
    expect(internalPath("mailto:a@b.c", BASE)).toBeNull();
    expect(internalPath("#top", BASE)).toBeNull();
  });

  it("suggests related posts that are not linked yet", () => {
    const c = (id: string, title: string, tagIds: string[], categoryId: string | null = null) => ({
      id,
      title,
      path: `/content/${id}`,
      categoryId,
      tagIds,
    });
    const ranked = rankLinkSuggestions(
      { ...c("a", "Sourdough starter basics", ["t1"]), alreadyLinked: new Set(["/content/d"]) },
      [
        c("a", "same", ["t1"]),
        c("b", "Sourdough scoring tips", ["t1"]),
        c("c", "Cycling to work", ["t9"]),
        c("d", "Sourdough hydration", ["t1"]),
      ],
    );
    expect(ranked.map((r) => r.id)).toEqual(["b"]);
  });
});

describe("redirect rules", () => {
  const table = new Map([["/b", "/c"]]);
  it("accepts a plain redirect", () =>
    expect(planRedirect(new Map(), "/Old/", "/new")).toEqual({ ok: true, to: "/new", repoint: [] }));
  it("collapses chains to the final destination", () =>
    expect(planRedirect(table, "/a", "/b")).toEqual({ ok: true, to: "/c", repoint: [] }));
  it("repoints redirects that pointed at the new source", () =>
    expect(planRedirect(table, "/c", "/z")).toEqual({ ok: true, to: "/z", repoint: ["/b"] }));
  it("rejects loops", () => {
    expect(planRedirect(table, "/c", "/b").ok).toBe(false);
    expect(planRedirect(new Map(), "/a", "/a").ok).toBe(false);
  });
  it("rejects reserved sources and bad targets", () => {
    expect(planRedirect(new Map(), "/admin/x", "/y").ok).toBe(false);
    expect(planRedirect(new Map(), "/", "/y").ok).toBe(false);
    expect(planRedirect(new Map(), "//evil.com", "/y").ok).toBe(false);
    expect(planRedirect(new Map(), "/a", "javascript:alert(1)").ok).toBe(false);
  });
  it("allows external destinations", () =>
    expect(planRedirect(new Map(), "/a", "https://example.org/x")).toMatchObject({ ok: true }));
});
