import { describe, expect, it } from "vitest";
import { analyze } from "@/modules/moderation/analyzer";
import type { DetectorInput } from "@/modules/moderation/detectors";
import {
  fingerprint,
  jaccard,
  lshBands,
  minhash,
  normalizeText,
  paragraphHashes,
  shingles,
  words,
} from "@/modules/moderation/text";
import {
  COMMUTING,
  GIBBERISH,
  KEYWORD_STUFFED,
  SOURDOUGH_A,
  SOURDOUGH_A_LIGHTLY_EDITED,
  SOURDOUGH_B,
  SPAM_BODY,
} from "../support/articles";

const sh = (t: string) => shingles(words(normalizeText(t)));
const sharedBands = (a: string, b: string) => {
  const bb = new Set(lshBands(minhash(sh(b))));
  return lshBands(minhash(sh(a))).filter((x) => bb.has(x)).length;
};

const input = (over: Partial<DetectorInput> & { text: string }): DetectorInput => ({
  kind: "post",
  title: "A title",
  excerpt: "",
  seoTitle: "",
  seoDescription: "",
  links: [],
  blockedPhrases: [],
  thinWords: 120,
  context: { recentSubmissions: 0, recentRejected: 0, accountAgeDays: 400, duplicates: [] },
  ...over,
});
const THRESHOLDS = { medium: 35, high: 70 };

describe("text normalisation and fingerprints", () => {
  it("ignores case, punctuation, markup and links", () => {
    expect(normalizeText("Hello,  <b>World</b>!! See https://x.example/a?b=1 — Ünïcode")).toBe(
      "hello world see ünïcode",
    );
  });

  it("gives identical fingerprints to text that differs only in case and punctuation", () => {
    const a = fingerprint("Title", SOURDOUGH_A);
    const b = fingerprint("TITLE!", SOURDOUGH_A.toUpperCase().replace(/,/g, ";"));
    expect(b.normHash).toBe(a.normHash);
    expect(b.titleNormHash).toBe(a.titleNormHash);
    expect(b.exactHash).not.toBe(a.exactHash);
  });

  it("minhash is deterministic and estimates similarity", () => {
    expect(minhash(sh(SOURDOUGH_A))).toEqual(minhash(sh(SOURDOUGH_A)));
    const sim = jaccard(sh(SOURDOUGH_A), sh(SOURDOUGH_A_LIGHTLY_EDITED));
    expect(sim).toBeGreaterThan(0.7);
  });

  it("near duplicates share LSH bands; independent articles on the same topic do not match", () => {
    expect(sharedBands(SOURDOUGH_A, SOURDOUGH_A_LIGHTLY_EDITED)).toBeGreaterThan(8);
    expect(sharedBands(SOURDOUGH_A, SOURDOUGH_B)).toBe(0);
    expect(jaccard(sh(SOURDOUGH_A), sh(SOURDOUGH_B))).toBeLessThan(0.05);
    expect(sharedBands(SOURDOUGH_A, COMMUTING)).toBe(0);
  });

  it("fingerprints only long paragraphs, once each", () => {
    const long = SOURDOUGH_A.split("\n\n")[0]!;
    const hashes = paragraphHashes(`Short heading\n${long}\n${long}\nok`);
    expect(hashes).toHaveLength(1);
  });
});

describe("analyzer", () => {
  it("passes ordinary articles on a common topic with a low score", () => {
    for (const text of [SOURDOUGH_A, SOURDOUGH_B, COMMUTING]) {
      const r = analyze(input({ text, title: "Notes on a topic" }), THRESHOLDS);
      expect(r.band, JSON.stringify(r.signals)).toBe("low");
    }
  });

  it("scores spam as high with readable reasons", () => {
    const r = analyze(input({ text: SPAM_BODY, links: ["https://bit.ly/a1", "https://cheap.xyz/pills"] }), THRESHOLDS);
    expect(r.band).toBe("high");
    expect(r.signals.map((s) => s.code)).toEqual(expect.arrayContaining(["spam.phrases", "spam.urls"]));
    for (const s of r.signals) expect(s.explanation.length).toBeGreaterThan(10);
  });

  it("flags keyword stuffing, repetition, gibberish and thin content", () => {
    const stuffed = analyze(input({ text: KEYWORD_STUFFED }), THRESHOLDS).signals.map((s) => s.code);
    expect(stuffed).toEqual(expect.arrayContaining(["quality.stuffing", "quality.repetition"]));
    expect(analyze(input({ text: GIBBERISH }), THRESHOLDS).signals.map((s) => s.code)).toContain("quality.gibberish");
    expect(analyze(input({ text: "Too short." }), THRESHOLDS).signals.map((s) => s.code)).toContain("quality.thin");
  });

  it("scales duplicate signals and never exceeds 100", () => {
    const r = analyze(
      input({
        text: SOURDOUGH_A,
        context: {
          recentSubmissions: 12,
          recentRejected: 5,
          accountAgeDays: 0.1,
          duplicates: [{ level: "exact", similarity: 1, subjectId: "a".repeat(24) }],
        },
      }),
      THRESHOLDS,
    );
    expect(r.signals.map((s) => s.code)).toContain("dup.exact");
    expect(r.score).toBeLessThanOrEqual(100);
    expect(r.band).toBe("high");
  });

  it("honours custom blocked phrases and thresholds", () => {
    const text = `${COMMUTING} Visit my totally legit pharmacy for amazing results.`;
    expect(analyze(input({ text }), THRESHOLDS).band).toBe("low");
    const blocked = analyze(input({ text, blockedPhrases: ["legit pharmacy"] }), { medium: 10, high: 40 });
    expect(blocked.signals.map((s) => s.code)).toContain("spam.phrases");
    expect(blocked.band).not.toBe("low");
  });

  it("never describes content as AI-generated", () => {
    const all = [SPAM_BODY, KEYWORD_STUFFED, GIBBERISH].flatMap((text) => analyze(input({ text }), THRESHOLDS).signals);
    expect(JSON.stringify(all).toLowerCase()).not.toMatch(/\bai\b|artificial|generated by/);
  });
});
