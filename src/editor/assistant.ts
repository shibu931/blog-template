/**
 * Writing-assistant interface. The default implementation is local and deterministic
 * (no network, no third party). A provider-backed implementation (grammar, rewrite,
 * summary) can be swapped in later behind the same interface; until then those
 * capabilities report "unsupported" instead of pretending to work.
 */

export type AssistantCapability = "readability" | "keywords" | "grammar" | "rewrite" | "summarize";

export interface ReadabilityResult {
  /** Flesch reading ease, 0–100 (higher is easier). */
  score: number;
  label: string;
  sentences: number;
  avgWordsPerSentence: number;
}
export interface KeywordResult {
  keywords: { word: string; count: number }[];
}

export interface WritingAssistant {
  supports(capability: AssistantCapability): boolean;
  readability(text: string): ReadabilityResult;
  keywords(text: string, limit?: number): KeywordResult;
}

const STOP = new Set(
  "a an and are as at be but by for from has have he her his i in is it its of on or our she so that the their them they this to was we were what when which who will with you your not can do does if more most no than then there these those been being into out up about also just very".split(
    " ",
  ),
);

function syllables(word: string): number {
  const w = word.toLowerCase().replace(/[^a-z]/g, "");
  if (!w) return 0;
  if (w.length <= 3) return 1;
  const groups = w
    .replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, "")
    .replace(/^y/, "")
    .match(/[aeiouy]{1,2}/g);
  return Math.max(groups?.length ?? 1, 1);
}

function label(score: number): string {
  if (score >= 80) return "Easy to read";
  if (score >= 60) return "Plain English";
  if (score >= 40) return "Fairly difficult";
  return "Difficult";
}

export const localAssistant: WritingAssistant = {
  supports: (c) => c === "readability" || c === "keywords",
  readability(text) {
    const words = text.match(/[A-Za-z']+/g) ?? [];
    const sentences = Math.max((text.match(/[^.!?]+[.!?]+(\s|$)/g) ?? []).length, words.length > 0 ? 1 : 0);
    if (words.length === 0 || sentences === 0)
      return { score: 0, label: "No text", sentences: 0, avgWordsPerSentence: 0 };
    const syl = words.reduce((n, w) => n + syllables(w), 0);
    const raw = 206.835 - 1.015 * (words.length / sentences) - 84.6 * (syl / words.length);
    const score = Math.round(Math.min(100, Math.max(0, raw)));
    return {
      score,
      label: label(score),
      sentences,
      avgWordsPerSentence: Math.round((words.length / sentences) * 10) / 10,
    };
  },
  keywords(text, limit = 8) {
    const counts = new Map<string, number>();
    for (const w of text.toLowerCase().match(/[a-z][a-z'-]{2,}/g) ?? []) {
      if (!STOP.has(w)) counts.set(w, (counts.get(w) ?? 0) + 1);
    }
    return {
      keywords: [...counts.entries()]
        .filter(([, n]) => n > 1)
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, limit)
        .map(([word, count]) => ({ word, count })),
    };
  },
};
