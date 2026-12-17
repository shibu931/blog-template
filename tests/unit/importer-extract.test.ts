import { describe, expect, it } from "vitest";
import { blocksToDocument, blocksToText, elementToBlocks } from "@/modules/importer/extract/blocks";
import { parseDocument } from "@/modules/importer/extract/dom";
import { detectPart } from "@/modules/importer/extract/metadata";
import { extractStory, type ExtractInput } from "@/modules/importer/extract/pipeline";
import { checkUrlShape, normalizeSourceUrl, parseWayback, unwrapWayback } from "@/modules/importer/url";
import { postDocumentSchema } from "@/editor/document";
import {
  AD_HEAVY_STORY,
  AD_ONLY_PAGE,
  EMPTY_PAGE,
  FOR_SALE_PAGE,
  JSONLD_STORY,
  NAV_HEAVY_STORY,
  NORMAL_STORY,
  PARTIAL_STORY,
  REDIRECT_PAGE,
  STORY_PARAGRAPHS,
  TABLE_STORY,
} from "../support/importer-pages";

const ORIGINAL = "http://velvetnights.example/stories/the-lake-house-part-1/";
const run = (html: string, over: Partial<ExtractInput> = {}) =>
  extractStory({
    html,
    httpStatus: 200,
    originalUrl: ORIGINAL,
    mode: "auto",
    extractMetadata: true,
    detectMultipart: true,
    integrityChecks: true,
    ...over,
  });
const paragraphs = (r: ReturnType<typeof run>) => blocksToText(r.blocks).split("\n\n");

describe("Wayback URLs", () => {
  it("parses snapshot, timestamp and original address", () => {
    const ref = parseWayback("https://web.archive.org/web/20200815031059/https://example.com/story-part-1/");
    expect(ref).toEqual({
      timestamp: "20200815031059",
      originalUrl: "https://example.com/story-part-1/",
      snapshotUrl: "https://web.archive.org/web/20200815031059/https://example.com/story-part-1/",
      rawUrl: "https://web.archive.org/web/20200815031059id_/https://example.com/story-part-1/",
    });
  });

  it("handles flags, collapsed slashes, missing schemes and query strings", () => {
    expect(parseWayback("https://web.archive.org/web/20200815031059if_/http://example.com/a")?.originalUrl).toBe(
      "http://example.com/a",
    );
    expect(parseWayback("http://web.archive.org/web/2014/http:/example.com/a?id=3")?.originalUrl).toBe(
      "http://example.com/a?id=3",
    );
    expect(parseWayback("https://web.archive.org/web/20140101000000/example.com/story")?.originalUrl).toBe(
      "http://example.com/story",
    );
  });

  it("rejects non-snapshot archive addresses and other hosts", () => {
    expect(parseWayback("https://web.archive.org/web/*/example.com/*")).toBeNull();
    expect(parseWayback("https://web.archive.org/")).toBeNull();
    expect(parseWayback("https://example.com/web/20200101/http://x.com")).toBeNull();
    expect(parseWayback("https://web.archive.org/web/20200101/javascript:alert(1)")).toBeNull();
    expect(unwrapWayback("https://web.archive.org/web/2015/http://a.example/b")).toBe("http://a.example/b");
  });

  it("validates address shape", () => {
    expect(checkUrlShape("ftp://example.com/a")).toBe("protocol");
    expect(checkUrlShape("not a url")).toBe("invalid");
    expect(checkUrlShape("http://user:pw@example.com/")).toBe("credentials");
    expect(checkUrlShape("http://example.com:8080/")).toBe("port");
    expect(checkUrlShape("http://127.0.0.1/")).toBe("ip_literal");
    expect(checkUrlShape("http://[::1]/")).toBe("ip_literal");
    expect(checkUrlShape("https://web.archive.org/web/*/example.com")).toBe("wayback_no_snapshot");
    expect(checkUrlShape("https://example.com/story")).toBeNull();
  });

  it("normalizes original addresses for duplicate checks", () => {
    expect(normalizeSourceUrl("https://WWW.Example.com/story/?utm_source=x&b=2&a=1#c")).toBe(
      "example.com/story?a=1&b=2",
    );
    expect(normalizeSourceUrl("http://example.com/story")).toBe(normalizeSourceUrl("https://www.example.com/story/"));
  });
});

describe("story extraction", () => {
  it("extracts a normal story and removes ads, navigation, widgets, comments and the toolbar", () => {
    const r = run(NORMAL_STORY);
    expect(r.pageKind).toBe("story");
    expect(paragraphs(r)).toEqual(STORY_PARAGRAPHS);
    const text = blocksToText(r.blocks);
    for (const junk of [
      "HOT SINGLES",
      "Wayback toolbar",
      "Top stories",
      "Share on Facebook",
      "Great story",
      "We use cookies",
      "Terms",
      "Next part",
    ]) {
      expect(text).not.toContain(junk);
    }
    // ~200 words: a short story, so confidence is capped below the long-story level.
    expect(r.confidence).toBeGreaterThanOrEqual(0.7);
  });

  it("reads metadata from the page without inventing anything", () => {
    const m = run(NORMAL_STORY).metadata;
    expect(m.title).toBe("The Lake House - Part 1");
    expect(m.author).toBe("Velvet Rose");
    expect(m.publishedAt).toBe("2014-06-02T20:15:00.000Z");
    expect(m.category).toBe("Romance");
    expect(m.subcategory).toBe("Reunion");
    expect(m.tags).toEqual(["romance", "second chances"]);
    expect(m.description).toBe("Mara returns to the lake house after two years.");
    expect(m.partNumber).toBe(1);
    expect(m.seriesTitle).toBe("The Lake House");
    expect(m.nextUrl).toBe("http://velvetnights.example/stories/the-lake-house-part-2/");

    const bare = run(EMPTY_PAGE.replace('<div id="content"></div>', `<div>${"word ".repeat(200)}</div>`)).metadata;
    expect(bare.author).toBeNull();
    expect(bare.publishedAt).toBeNull();
    expect(bare.tags).toEqual([]);
  });

  it("handles table layouts with <br><br> paragraphs, entities and a byline line", () => {
    const r = run(TABLE_STORY, { originalUrl: "http://old.example/storm/chapter3.html" });
    expect(r.pageKind).toBe("story");
    const ps = paragraphs(r);
    expect(ps[0]).toBe(
      "It was after midnight when the power went out. Jess swore under her breath — “Shit, not now” — and felt her way along the hallway wall.",
    );
    expect(ps).toContain("“Ben?” she called. Nothing. Then, from the dark at the bottom of the stairs: “I’m here.”");
    expect(ps).toContain("* * *");
    expect(ps.at(-1)).toBe(
      "By morning the storm had moved out over the water, leaving the yard full of branches and the air clean and sharp. Neither of them mentioned the night before, but neither of them left, either.",
    );
    const text = blocksToText(r.blocks);
    expect(text).not.toMatch(/Cheap pills|Casino|Submit|Chapter 4/);
    expect(r.metadata.author).toBe("NightOwl");
    expect(r.metadata.partNumber).toBe(3);
    expect(r.metadata.seriesTitle).toBe("Summer Storm");
    expect(r.metadata.nextUrl).toBe("http://old.example/storm/chapter4.html");
  });

  it("keeps the story from advertisement-heavy and navigation-heavy pages", () => {
    const ads = run(AD_HEAVY_STORY);
    expect(ads.pageKind).toBe("story");
    expect(paragraphs(ads)).toHaveLength(4);
    expect(blocksToText(ads.blocks)).not.toMatch(/Click here|Advertisement|Sponsored|newsletter/);
    const nav = run(NAV_HEAVY_STORY);
    expect(paragraphs(nav)).toHaveLength(4);
    expect(blocksToText(nav.blocks)).not.toMatch(/Category \d|Story number/);
  });

  it("falls back to structured data when the page body is an app shell", () => {
    const r = run(JSONLD_STORY);
    expect(r.method).toBe("structured");
    expect(paragraphs(r)).toHaveLength(3);
    expect(r.metadata.author).toBe("Indigo");
    expect(r.metadata.publishedAt).toBe("2016-09-10T00:00:00.000Z");
  });

  it("recognises pages that are not stories", () => {
    const redirect = run(REDIRECT_PAGE);
    expect(redirect.pageKind).toBe("redirect");
    expect(redirect.redirectTo).toBe("http://velvetnights.example/stories/moved/");
    expect(run(FOR_SALE_PAGE).pageKind).toBe("for_sale");
    expect(run(EMPTY_PAGE).pageKind).toBe("empty");
    expect(run(AD_ONLY_PAGE).pageKind).toBe("ad_only");
    expect(run(NORMAL_STORY, { httpStatus: 404 }).pageKind).toBe("archive_error");
    for (const page of [REDIRECT_PAGE, FOR_SALE_PAGE, EMPTY_PAGE, AD_ONLY_PAGE]) expect(run(page).blocks).toEqual([]);
  });

  it("flags partially archived stories instead of guessing the rest", () => {
    const r = run(PARTIAL_STORY);
    expect(r.pageKind).toBe("story");
    const codes = r.warnings.map((w) => w.code);
    expect(codes).toContain("ends_abruptly");
    expect(codes).toContain("partial_capture");
    expect(paragraphs(r).at(-1)).toMatch(/and she$/);
  });

  it("honours an explicit extraction mode and profile selectors", () => {
    const viaProfile = run(NORMAL_STORY, { mode: "profile", profile: { contentSelectors: [".storytext"] } });
    expect(viaProfile.method).toBe("profile");
    expect(paragraphs(viaProfile)).toEqual(STORY_PARAGRAPHS);
    const noProfile = run(NORMAL_STORY, { mode: "profile" });
    expect(noProfile.blocks).toEqual([]);
    expect(noProfile.warnings.map((w) => w.code)).toContain("nothing_found");
    expect(run(NORMAL_STORY, { mode: "generic" }).method).toBe("generic");
  });

  it("produces a document the editor schema accepts", () => {
    for (const page of [NORMAL_STORY, TABLE_STORY, AD_HEAVY_STORY, JSONLD_STORY]) {
      expect(postDocumentSchema.safeParse(blocksToDocument(run(page).blocks)).success).toBe(true);
    }
  });
});

describe("content preservation", () => {
  it("never masks or removes adult vocabulary", () => {
    const text = blocksToText(run(NORMAL_STORY).blocks);
    expect(text).toContain("what the fuck else was there to do?");
    expect(text).toContain("every damn day");
    expect(text).not.toMatch(/f\*+k|\*{3,}|\[censored\]/i);
    expect(blocksToText(run(TABLE_STORY, { originalUrl: "http://old.example/s.html" }).blocks)).toContain(
      "“Shit, not now”",
    );
  });

  it("keeps paragraph order, dialogue, punctuation and emphasis exactly", () => {
    const r = run(NORMAL_STORY);
    expect(paragraphs(r)).toEqual(STORY_PARAGRAPHS); // order and every character
    const table = run(TABLE_STORY, { originalUrl: "http://old.example/s.html" });
    const italic = table.blocks.flatMap((b) => b.inlines).find((i) => i.text.startsWith("Of course you are"));
    expect(italic?.marks).toEqual(["italic"]);
  });

  it("converts markup faithfully: headings, quotes, rules and line breaks", () => {
    const doc = parseDocument(
      "<div><h2>One</h2><p>a <b>bold</b> line<br>next line</p><blockquote><p>quoted</p></blockquote><hr><p>end.</p></div>",
    );
    const blocks = elementToBlocks(doc.body);
    expect(blocks.map((b) => b.type)).toEqual(["heading", "paragraph", "quote", "rule", "paragraph"]);
    expect(blocksToText(blocks)).toBe("One\n\na bold line\nnext line\n\nquoted\n\nend.");
  });
});

describe("multi-part detection", () => {
  it.each([
    ["The Lake House - Part 3", 3, "The Lake House"],
    ["Summer Storm (Chapter 12)", 12, "Summer Storm"],
    ["Night Moves, Pt. IV", 4, "Night Moves"],
    ["Second Chances: Part Two", 2, "Second Chances"],
    ["Wildfire (2 of 5)", 2, "Wildfire"],
    ["The Final Chapter", null, null],
    ["Room 101", null, null],
  ])("%s", (title, part, series) => {
    expect(detectPart(title)).toEqual({ partNumber: part, seriesTitle: series });
  });
});
