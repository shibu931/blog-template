import "server-only";
import { enforceRateLimit } from "@/server/rate-limit";
import { isAppError } from "@/server/errors";
import { safeFetch, SafeFetchError, type SafeFetchOptions } from "../fetch/safe-fetch";
import type { DetectedSource } from "../shared";
import { normalizeSourceUrl, parseWayback, WAYBACK_HOST } from "../url";
import type { RetrievalOutcome, RetrievalProblem, SourceAdapter } from "./types";

/**
 * Internet Archive adapter. Fetches the raw archived bytes (`id_` form: no toolbar, links not
 * rewritten), follows only Wayback-internal redirects, and refuses to use a different snapshot
 * or a different archived address than the one submitted: those are offered as choices.
 *
 * Shared, conservative request budget towards the archive (all Super Admins together).
 */
export const WAYBACK_RATE = { limit: 15, windowMs: 60_000 };

const ARCHIVE_HOSTS = new Set([WAYBACK_HOST, "archive.org"]);

export function waybackAdapter(fetchOptions: Partial<SafeFetchOptions> = {}): SourceAdapter {
  const allow = (url: URL) =>
    ARCHIVE_HOSTS.has(url.hostname.toLowerCase())
      ? null
      : "The archive redirected to an address outside the Internet Archive.";

  async function budget(): Promise<RetrievalProblem | null> {
    try {
      await enforceRateLimit("importer:wayback", WAYBACK_RATE);
      return null;
    } catch (err) {
      if (isAppError(err) && err.code === "RATE_LIMITED") {
        return {
          code: "rate_limited",
          message: "Too many archive requests in the last minute. Wait a moment and try again.",
          alternatives: [],
        };
      }
      throw err;
    }
  }

  /** Closest capture according to the Wayback availability API, offered (never used) as an alternative. */
  async function closest(originalUrl: string, timestamp: string): Promise<{ url: string; timestamp: string }[]> {
    if (await budget()) return [];
    try {
      const api = `https://archive.org/wayback/available?url=${encodeURIComponent(originalUrl)}&timestamp=${timestamp}`;
      const res = await safeFetch(api, {
        allow,
        expect: "json",
        timeoutMs: 10_000,
        maxBytes: 64 * 1024,
        ...fetchOptions,
      });
      const data = JSON.parse(res.html) as {
        archived_snapshots?: { closest?: { available?: boolean; url?: string; timestamp?: string; status?: string } };
      };
      const c = data.archived_snapshots?.closest;
      if (!c?.available || !c.url || !c.timestamp || (c.status && !c.status.startsWith("2"))) return [];
      const ref = parseWayback(c.url.replace(/^http:/, "https:"));
      return ref ? [{ url: ref.snapshotUrl, timestamp: ref.timestamp }] : [];
    } catch {
      return [];
    }
  }

  return {
    kind: "wayback",
    async retrieve(source: DetectedSource): Promise<RetrievalOutcome> {
      const ref = parseWayback(source.snapshotUrl ?? source.fetchUrl);
      if (!ref)
        return {
          ok: false,
          problem: { code: "fetch_failed", message: "Not a Wayback snapshot address.", alternatives: [] },
        };
      const limited = await budget();
      if (limited) return { ok: false, problem: limited };

      let res;
      try {
        res = await safeFetch(ref.rawUrl, { allow, timeoutMs: 25_000, ...fetchOptions });
      } catch (err) {
        if (err instanceof SafeFetchError) {
          const code =
            err.code === "not_allowed"
              ? "not_allowed"
              : err.code === "blocked_address"
                ? "blocked_address"
                : err.code === "timeout"
                  ? "archive_unavailable"
                  : "fetch_failed";
          return { ok: false, problem: { code, message: err.message, alternatives: [] } };
        }
        throw err;
      }

      // Wayback redirects to the nearest capture, or to where the archived page itself redirected.
      const final = parseWayback(res.finalUrl);
      if (final && res.chain.length > 1) {
        const sameAddress = normalizeSourceUrl(final.originalUrl) === normalizeSourceUrl(ref.originalUrl);
        if (!sameAddress) {
          return {
            ok: false,
            problem: {
              code: "archived_redirect",
              message: `The archived page redirected to a different address (${final.originalUrl}). Nothing was imported; open the alternative if it is the story.`,
              pageKind: "redirect",
              alternatives: [{ url: final.snapshotUrl, timestamp: final.timestamp }],
            },
          };
        }
        if (final.timestamp !== ref.timestamp) {
          return {
            ok: false,
            problem: {
              code: "snapshot_changed",
              message: `The archive has no capture at exactly ${ref.timestamp}; it offered the capture from ${final.timestamp}. Nothing was imported; choose that snapshot to continue.`,
              alternatives: [{ url: final.snapshotUrl, timestamp: final.timestamp }],
            },
          };
        }
      }
      if (res.status === 404) {
        return {
          ok: false,
          problem: {
            code: "missing_snapshot",
            message: "The archive has no copy of this page at that time.",
            pageKind: "archive_error",
            alternatives: await closest(ref.originalUrl, ref.timestamp),
          },
        };
      }
      if (res.status === 429 || res.status >= 500) {
        return {
          ok: false,
          problem: {
            code: "archive_unavailable",
            message: `The Internet Archive is unavailable right now (HTTP ${res.status}). Try again later.`,
            alternatives: [],
          },
        };
      }
      return {
        ok: true,
        retrieval: {
          html: res.html,
          httpStatus: res.status,
          finalUrl: res.finalUrl,
          chain: res.chain,
          bytes: res.bytes,
        },
      };
    },
  };
}
