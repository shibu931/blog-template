import type { DetectedSource, PageKind } from "../shared";

/** What a source adapter hands to the extraction pipeline. */
export interface Retrieval {
  html: string;
  httpStatus: number;
  finalUrl: string;
  chain: { url: string; status: number }[];
  bytes: number;
}

/** A retrieval the importer must not use as-is; the Super Admin decides what to do. */
export interface RetrievalProblem {
  code:
    | "snapshot_changed"
    | "archived_redirect"
    | "missing_snapshot"
    | "archive_unavailable"
    | "rate_limited"
    | "not_allowed"
    | "blocked_address"
    | "fetch_failed";
  message: string;
  pageKind?: PageKind;
  /** Snapshots to offer instead (never used automatically). */
  alternatives: { url: string; timestamp: string }[];
}

export type RetrievalOutcome = { ok: true; retrieval: Retrieval } | { ok: false; problem: RetrievalProblem };

export interface SourceAdapter {
  readonly kind: DetectedSource["kind"];
  retrieve(source: DetectedSource): Promise<RetrievalOutcome>;
}
