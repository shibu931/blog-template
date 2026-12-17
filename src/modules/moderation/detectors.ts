import { normalizeText, words } from "./text";

/**
 * Content detectors (ARCHITECTURE.md §8). Pure functions: each looks at one aspect of the
 * content and returns zero or more *signals* — risk indicators with a plain-language
 * explanation, never a verdict. Nothing here claims content is "AI-generated".
 */

export type SignalGroup = "spam" | "quality" | "dup";

export interface Signal {
  code: string;
  group: SignalGroup;
  /** 0..1 — how strongly the indicator fires. */
  severity: number;
  /** Maximum points this signal can add to the score. */
  weight: number;
  explanation: string;
  evidence?: string;
}

export interface DuplicateMatch {
  /** `exact`, `normalized`, `near`, `title`, `paragraph` */
  level: "exact" | "normalized" | "near" | "title" | "paragraph";
  similarity: number;
  /** Matched post or comment id. */
  subjectId: string;
  detail?: string;
}

export interface DetectorInput {
  kind: "post" | "comment";
  title: string;
  /** Plain text of the body. */
  text: string;
  excerpt: string;
  seoTitle: string;
  seoDescription: string;
  /** hrefs found in the body. */
  links: string[];
  blockedPhrases: string[];
  thinWords: number;
  /** Context from the database (counts only; detectors stay pure). */
  context: {
    recentSubmissions: number;
    recentRejected: number;
    accountAgeDays: number | null;
    duplicates: DuplicateMatch[];
  };
}

export type Detector = (input: DetectorInput) => Signal[];

const SPAM_PHRASES = [
  "buy now",
  "click here",
  "limited time offer",
  "act now",
  "free money",
  "work from home",
  "make money fast",
  "casino",
  "viagra",
  "cheap pills",
  "earn $",
  "100% free",
  "no credit check",
  "weight loss miracle",
  "crypto giveaway",
  "double your bitcoin",
  "telegram me",
  "whatsapp me",
];

const SHORTENERS = new Set([
  "bit.ly",
  "tinyurl.com",
  "t.co",
  "goo.gl",
  "ow.ly",
  "is.gd",
  "cutt.ly",
  "rb.gy",
  "shorturl.at",
]);
const RISKY_TLDS = new Set(["xyz", "top", "click", "gq", "tk", "ml", "cf", "work", "loan", "buzz"]);

function hostOf(href: string): string | null {
  try {
    return new URL(href).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
}

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

export const linkDetector: Detector = ({ kind, text, links }) => {
  const inline = text.match(/https?:\/\/|www\./gi)?.length ?? 0;
  const count = Math.max(links.length, inline);
  const wc = Math.max(words(normalizeText(text)).length, 1);
  const out: Signal[] = [];
  const limit = kind === "comment" ? 2 : 10;
  if (count > limit) {
    out.push({
      code: "spam.links",
      group: "spam",
      severity: clamp01((count - limit) / (limit * 2)),
      weight: 30,
      explanation: `Contains ${count} links, more than the usual ${limit} for this kind of content.`,
    });
  }
  const density = count / (wc / 100);
  if (count >= 3 && density > 4) {
    out.push({
      code: "spam.links",
      group: "spam",
      severity: clamp01(density / 15),
      weight: 25,
      explanation: `About ${density.toFixed(1)} links per 100 words — unusually link-heavy.`,
    });
  }
  return out;
};

export const phraseDetector: Detector = ({ title, text, excerpt, blockedPhrases }) => {
  const hay = normalizeText(`${title} ${excerpt} ${text}`);
  const hits = new Set<string>();
  for (const p of [...SPAM_PHRASES, ...blockedPhrases]) {
    const n = normalizeText(p);
    if (n.length >= 3 && ` ${hay} `.includes(` ${n} `)) hits.add(p);
  }
  if (hits.size === 0) return [];
  return [
    {
      code: "spam.phrases",
      group: "spam",
      severity: clamp01(hits.size / 3),
      weight: 45,
      explanation: `Contains phrases often used in spam: ${[...hits].slice(0, 5).join(", ")}.`,
      evidence: [...hits].slice(0, 10).join(" | "),
    },
  ];
};

export const urlDetector: Detector = ({ text, links }) => {
  const all = [...links, ...(text.match(/https?:\/\/[^\s)"']+/gi) ?? [])];
  const hosts = all.map(hostOf).filter((h): h is string => h !== null);
  if (hosts.length === 0) return [];
  const out: Signal[] = [];
  const short = hosts.filter((h) => SHORTENERS.has(h));
  if (short.length > 0) {
    out.push({
      code: "spam.urls",
      group: "spam",
      severity: clamp01(0.5 + short.length / 4),
      weight: 25,
      explanation: "Links go through URL shorteners, which hide the destination.",
      evidence: [...new Set(short)].join(", "),
    });
  }
  const risky = hosts.filter((h) => RISKY_TLDS.has(h.split(".").at(-1) ?? ""));
  if (risky.length > 0) {
    out.push({
      code: "spam.urls",
      group: "spam",
      severity: clamp01(0.4 + risky.length / 5),
      weight: 20,
      explanation: "Links to domains with extensions frequently abused by spam.",
      evidence: [...new Set(risky)].slice(0, 5).join(", "),
    });
  }
  const counts = new Map<string, number>();
  for (const h of hosts) counts.set(h, (counts.get(h) ?? 0) + 1);
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  if (top && top[1] >= 4) {
    out.push({
      code: "spam.urls",
      group: "spam",
      severity: clamp01(top[1] / 10),
      weight: 20,
      explanation: `The same site (${top[0]}) is linked ${top[1]} times.`,
    });
  }
  return out;
};

export const behaviourDetector: Detector = ({ context }) => {
  const out: Signal[] = [];
  if (context.recentSubmissions >= 5) {
    out.push({
      code: "spam.frequency",
      group: "spam",
      severity: clamp01((context.recentSubmissions - 4) / 10),
      weight: 25,
      explanation: `${context.recentSubmissions} submissions from this account in the last hour.`,
    });
  }
  if (context.accountAgeDays !== null && context.accountAgeDays < 1 && context.recentSubmissions >= 2) {
    out.push({
      code: "spam.accountBehavior",
      group: "spam",
      severity: 0.6,
      weight: 20,
      explanation: "A brand-new account is submitting repeatedly.",
    });
  }
  if (context.recentRejected >= 2) {
    out.push({
      code: "spam.accountBehavior",
      group: "spam",
      severity: clamp01(context.recentRejected / 5),
      weight: 25,
      explanation: `${context.recentRejected} recent submissions from this account were rejected or marked as spam.`,
    });
  }
  return out;
};

export const thinDetector: Detector = ({ kind, text, thinWords }) => {
  if (kind !== "post") return [];
  const n = words(normalizeText(text)).length;
  if (n >= thinWords) return [];
  return [
    {
      code: "quality.thin",
      group: "quality",
      severity: clamp01(1 - n / thinWords),
      weight: 25,
      explanation: `Only ${n} words — thinner than the ${thinWords}-word guide for an article.`,
    },
  ];
};

export const repetitionDetector: Detector = ({ text }) => {
  const tokens = words(normalizeText(text));
  if (tokens.length < 40) return [];
  const out: Signal[] = [];
  const unique = new Set(tokens).size / tokens.length;
  if (unique < 0.35) {
    out.push({
      code: "quality.repetition",
      group: "quality",
      severity: clamp01((0.35 - unique) / 0.25),
      weight: 30,
      explanation: `Only ${Math.round(unique * 100)}% of the words are distinct — the text repeats itself heavily.`,
    });
  }
  const sentences = text
    .split(/[.!?\n]+/)
    .map((s) => normalizeText(s))
    .filter((s) => words(s).length >= 4);
  if (sentences.length >= 4) {
    const dup = sentences.length - new Set(sentences).size;
    const ratio = dup / sentences.length;
    if (ratio > 0.3) {
      out.push({
        code: "quality.repetition",
        group: "quality",
        severity: clamp01(ratio),
        weight: 30,
        explanation: `${Math.round(ratio * 100)}% of the sentences are exact repeats.`,
      });
    }
  }
  return out;
};

export const gibberishDetector: Detector = ({ text }) => {
  const tokens = text.normalize("NFKC").toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length < 8) return [];
  let bad = 0;
  for (const t of tokens) {
    const letters = t.replace(/[^\p{L}]/gu, "");
    if (letters.length >= 6 && !/[aeiouyàáâäãåæèéêëìíîïòóôöõøùúûüœ]/i.test(letters) && /^[a-z]+$/i.test(letters)) bad++;
    else if (letters.length >= 25) bad++;
    else if (/(.)\1{5,}/.test(t)) bad++;
  }
  const ratio = bad / tokens.length;
  if (ratio < 0.15) return [];
  return [
    {
      code: "quality.gibberish",
      group: "quality",
      severity: clamp01(ratio * 2),
      weight: 40,
      explanation: `${Math.round(ratio * 100)}% of the words look like random characters.`,
    },
  ];
};

const STOP = new Set(
  "the a an and or but of to in on at for with by from is are was were be been it this that these those as not no you your we our i they he she his her their its".split(
    " ",
  ),
);

export const stuffingDetector: Detector = ({ text }) => {
  const tokens = words(normalizeText(text)).filter((t) => t.length > 2 && !STOP.has(t));
  if (tokens.length < 60) return [];
  const counts = new Map<string, number>();
  for (const t of tokens) counts.set(t, (counts.get(t) ?? 0) + 1);
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  if (!top) return [];
  const share = top[1] / tokens.length;
  if (share < 0.12) return [];
  return [
    {
      code: "quality.stuffing",
      group: "quality",
      severity: clamp01(share / 0.3),
      weight: 30,
      explanation: `“${top[0]}” makes up ${Math.round(share * 100)}% of the meaningful words — possible keyword stuffing.`,
    },
  ];
};

export const metadataDetector: Detector = ({ kind, title, text, excerpt, seoDescription }) => {
  if (kind !== "post") return [];
  const body = new Set(words(normalizeText(text)));
  if (body.size < 30) return [];
  const meta = words(normalizeText(`${title} ${excerpt} ${seoDescription}`)).filter(
    (t) => t.length > 3 && !STOP.has(t),
  );
  if (meta.length < 4) return [];
  const missing = meta.filter((t) => !body.has(t)).length / meta.length;
  if (missing < 0.8) return [];
  return [
    {
      code: "quality.metadataMismatch",
      group: "quality",
      severity: clamp01(missing),
      weight: 20,
      explanation:
        "The title and summary share almost no words with the body — the metadata may not describe the content.",
    },
  ];
};

export const duplicateDetector: Detector = ({ context }) => {
  const out: Signal[] = [];
  const by = (l: DuplicateMatch["level"]) => context.duplicates.filter((d) => d.level === l);
  const exact = by("exact")[0];
  if (exact) {
    out.push({
      code: "dup.exact",
      group: "dup",
      severity: 1,
      weight: 80,
      explanation: "The text is identical to existing content.",
    });
  }
  const norm = by("normalized")[0];
  if (norm && !exact) {
    out.push({
      code: "dup.normalized",
      group: "dup",
      severity: 1,
      weight: 75,
      explanation: "The text is identical to existing content apart from capitalisation or punctuation.",
    });
  }
  const near = by("near").sort((a, b) => b.similarity - a.similarity)[0];
  if (near && !exact && !norm) {
    out.push({
      code: "dup.nearMinHash",
      group: "dup",
      severity: clamp01(near.similarity),
      weight: 70,
      explanation: `About ${Math.round(near.similarity * 100)}% of the wording matches existing content.`,
    });
  }
  const title = by("title")[0];
  if (title) {
    out.push({
      code: "dup.title",
      group: "dup",
      severity: clamp01(title.similarity),
      weight: 20,
      explanation: "The title is the same as, or very close to, an existing title.",
    });
  }
  const paras = by("paragraph");
  if (paras.length > 0) {
    out.push({
      code: "dup.paragraph",
      group: "dup",
      severity: clamp01(paras.length / 4),
      weight: 40,
      explanation: `${paras.length} long paragraph${paras.length === 1 ? "" : "s"} appear word-for-word in other content.`,
    });
  }
  return out;
};

export const DETECTORS: Detector[] = [
  linkDetector,
  phraseDetector,
  urlDetector,
  behaviourDetector,
  thinDetector,
  repetitionDetector,
  gibberishDetector,
  stuffingDetector,
  metadataDetector,
  duplicateDetector,
];
