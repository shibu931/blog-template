import { describe, expect, it } from "vitest";
import {
  classifyChannel,
  cleanUtm,
  isBot,
  normalizeQuery,
  parseUserAgent,
  visitorId,
} from "@/modules/analytics/classify";
import { collectSchema } from "@/modules/analytics/schemas";

const CHROME =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";

describe("analytics classification", () => {
  it("drops bots and headless browsers", () => {
    expect(isBot(null)).toBe(true);
    expect(isBot("Googlebot/2.1 (+http://www.google.com/bot.html)")).toBe(true);
    expect(isBot("Mozilla/5.0 HeadlessChrome/120")).toBe(true);
    expect(isBot("curl/8.0.1")).toBe(true);
    expect(isBot(CHROME)).toBe(false);
  });

  it("summarises devices coarsely", () => {
    expect(parseUserAgent(CHROME)).toEqual({ type: "desktop", browser: "Chrome", os: "Windows" });
    expect(
      parseUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit Mobile Safari/604.1").type,
    ).toBe("mobile");
    expect(parseUserAgent("Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit Safari/604.1").type).toBe(
      "tablet",
    );
  });

  it("classifies channels: UTM beats referrer; own host and none are direct", () => {
    const own = "blog.example";
    expect(classifyChannel("", undefined, own)).toBe("direct");
    expect(classifyChannel("blog.example", undefined, own)).toBe("direct");
    expect(classifyChannel("www.google.com", undefined, own)).toBe("search");
    expect(classifyChannel("news.example.org", undefined, own)).toBe("referral");
    expect(classifyChannel("t.co", undefined, own)).toBe("social");
    expect(classifyChannel("www.reddit.com", undefined, own)).toBe("social");
    expect(classifyChannel("www.google.com", { medium: "email" }, own)).toBe("email");
    expect(classifyChannel("", { medium: "cpc" }, own)).toBe("paid");
    expect(classifyChannel("", { source: "partner" }, own)).toBe("campaign");
  });

  it("makes visitor ids that rotate daily and do not reveal their inputs", () => {
    const a = visitorId("secret-secret-secret-secret-12345", "2026-12-17", "203.0.113.5", CHROME);
    expect(a).toBe(visitorId("secret-secret-secret-secret-12345", "2026-12-17", "203.0.113.5", CHROME));
    expect(a).not.toBe(visitorId("secret-secret-secret-secret-12345", "2026-12-18", "203.0.113.5", CHROME));
    expect(a).not.toBe(visitorId("secret-secret-secret-secret-12345", "2026-12-17", "203.0.113.6", CHROME));
    expect(a).not.toContain("203");
  });

  it("cleans UTM values and search queries", () => {
    expect(cleanUtm({})).toBeUndefined();
    expect(cleanUtm({ campaign: "x".repeat(300) })?.campaign).toHaveLength(100);
    expect(normalizeQuery("  Heron\u0000   CENSUS ")).toBe("heron census");
  });

  it("accepts only known, bounded events", () => {
    const ok = { v: 1, sid: "abcdefgh1234", events: [{ id: "abcdefgh1234", type: "page_view", path: "/x" }] };
    expect(collectSchema.safeParse(ok).success).toBe(true);
    const bad = (e: object) =>
      collectSchema.safeParse({ ...ok, events: [{ id: "abcdefgh1234", path: "/x", ...e }] }).success;
    expect(bad({ type: "purchase" })).toBe(false);
    expect(bad({ type: "page_view", path: "http://evil.example/" })).toBe(false);
    expect(bad({ type: "page_view", extra: "field" })).toBe(false);
    expect(bad({ type: "engagement", activeMs: 10_000_000 })).toBe(false);
    expect(collectSchema.safeParse({ ...ok, events: [] }).success).toBe(false);
    expect(collectSchema.safeParse({ ...ok, events: new Array(21).fill(ok.events[0]) }).success).toBe(false);
  });
});
