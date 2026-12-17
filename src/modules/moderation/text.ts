import { createHash } from "node:crypto";

/**
 * Pure text utilities for content analysis (ARCHITECTURE.md §8): normalisation, shingling,
 * MinHash and LSH banding. No I/O, so they are unit-tested with fixtures.
 */

export const SHINGLE_SIZE = 5;
export const MINHASH_PERMUTATIONS = 128;
export const LSH_BANDS = 32;
export const LSH_ROWS = MINHASH_PERMUTATIONS / LSH_BANDS;
/** Paragraphs shorter than this are never fingerprinted (headings, one-liners, boilerplate). */
export const MIN_PARAGRAPH_WORDS = 25;

/** NFKC, lowercase, markup and punctuation stripped, whitespace collapsed. */
export function normalizeText(input: string): string {
  return input
    .normalize("NFKC")
    .toLowerCase()
    .replace(/<[^>]*>/g, " ")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function words(normalized: string): string[] {
  return normalized.length === 0 ? [] : normalized.split(" ");
}

export function sha256(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}

/** Exact fingerprint: whitespace-collapsed (case and punctuation kept). */
export function exactHash(plain: string): string {
  return sha256(plain.normalize("NFKC").replace(/\s+/g, " ").trim());
}

/** The set of 5-word shingles (as strings) of already normalised words. */
export function shingles(tokens: string[], size = SHINGLE_SIZE): Set<string> {
  const out = new Set<string>();
  if (tokens.length === 0) return out;
  if (tokens.length < size) {
    out.add(tokens.join(" "));
    return out;
  }
  for (let i = 0; i <= tokens.length - size; i++) out.add(tokens.slice(i, i + size).join(" "));
  return out;
}

export function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 1;
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  for (const x of small) if (large.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function mix(x: number): number {
  x ^= x >>> 16;
  x = Math.imul(x, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return x >>> 0;
}

const SEEDS: number[] = (() => {
  const seeds: number[] = [];
  let s = 0x9e3779b9;
  for (let i = 0; i < MINHASH_PERMUTATIONS; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    seeds.push(s);
  }
  return seeds;
})();

/** 128-slot MinHash signature of a shingle set (deterministic across processes). */
export function minhash(set: Set<string>): number[] {
  const sig = new Array<number>(MINHASH_PERMUTATIONS).fill(0xffffffff);
  for (const sh of set) {
    const base = fnv1a(sh);
    for (let i = 0; i < MINHASH_PERMUTATIONS; i++) {
      const v = mix((base ^ SEEDS[i]!) >>> 0);
      if (v < sig[i]!) sig[i] = v;
    }
  }
  return sig;
}

/** LSH keys: 32 bands of 4 rows, each a short string so a multikey index can find candidates. */
export function lshBands(sig: number[]): string[] {
  const out: string[] = [];
  for (let b = 0; b < LSH_BANDS; b++) {
    const rows = sig.slice(b * LSH_ROWS, (b + 1) * LSH_ROWS);
    out.push(`${b}:${rows.map((r) => r.toString(36)).join(".")}`);
  }
  return out;
}

/** Character trigram set, for title similarity. */
export function trigrams(normalized: string): Set<string> {
  const padded = ` ${normalized} `;
  const out = new Set<string>();
  for (let i = 0; i <= padded.length - 3; i++) out.add(padded.slice(i, i + 3));
  return out;
}

/** Paragraphs of ≥ MIN_PARAGRAPH_WORDS words, as `{hash, idx}`. */
export function paragraphHashes(plain: string): { hash: string; idx: number }[] {
  const out: { hash: string; idx: number }[] = [];
  const seen = new Set<string>();
  plain.split(/\n{1,}/).forEach((p, idx) => {
    const norm = normalizeText(p);
    if (words(norm).length < MIN_PARAGRAPH_WORDS) return;
    const hash = sha256(norm);
    if (seen.has(hash)) return;
    seen.add(hash);
    out.push({ hash, idx });
  });
  return out;
}

export interface Fingerprint {
  exactHash: string;
  normHash: string;
  titleNormHash: string;
  minhashBands: string[];
  shingleCount: number;
  paragraphs: { hash: string; idx: number }[];
}

export function fingerprint(title: string, plain: string): Fingerprint {
  const norm = normalizeText(plain);
  const tokens = words(norm);
  const set = shingles(tokens);
  return {
    exactHash: exactHash(plain),
    normHash: sha256(norm),
    titleNormHash: sha256(normalizeText(title)),
    minhashBands: set.size === 0 ? [] : lshBands(minhash(set)),
    shingleCount: set.size,
    paragraphs: paragraphHashes(plain),
  };
}
