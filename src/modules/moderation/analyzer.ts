import { DETECTORS, type DetectorInput, type Signal } from "./detectors";

/** Bump when detector logic changes so stored results can be told apart. */
export const ANALYZER_VERSION = 1;

export type RiskBand = "low" | "medium" | "high";

export interface Analysis {
  score: number;
  band: RiskBand;
  signals: Signal[];
}

export interface Thresholds {
  medium: number;
  high: number;
}

export function bandFor(score: number, t: Thresholds): RiskBand {
  return score >= t.high ? "high" : score >= t.medium ? "medium" : "low";
}

/** score = clamp(Σ weight × severity, 0, 100); the strongest signal per code counts once. */
export function analyze(input: DetectorInput, thresholds: Thresholds): Analysis {
  const best = new Map<string, Signal>();
  for (const detect of DETECTORS) {
    for (const s of detect(input)) {
      const key = s.code;
      const prev = best.get(key);
      if (!prev) best.set(key, s);
      else if (s.weight * s.severity > prev.weight * prev.severity) best.set(key, s);
    }
  }
  const signals = [...best.values()].sort((a, b) => b.weight * b.severity - a.weight * a.severity).slice(0, 50);
  const raw = signals.reduce((sum, s) => sum + s.weight * s.severity, 0);
  const score = Math.max(0, Math.min(100, Math.round(raw)));
  return { score, band: bandFor(score, thresholds), signals };
}
