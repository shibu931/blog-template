import "server-only";
import { enforceRateLimit } from "@/server/rate-limit";
import { isAppError } from "@/server/errors";
import { safeFetch, SafeFetchError, type SafeFetchOptions } from "../fetch/safe-fetch";
import type { DetectedSource } from "../shared";
import { bareHost, hostMatches } from "../url";
import type { RetrievalOutcome, SourceAdapter } from "./types";

/**
 * Authorized original site (live). Only domains a Super Admin registered with live fetching
 * allowed; every redirect must stay on that domain. Per-site request budget.
 */
export const LIVE_RATE = { limit: 10, windowMs: 60_000 };

export function liveAdapter(domain: string, fetchOptions: Partial<SafeFetchOptions> = {}): SourceAdapter {
  const allow = (url: URL) => (hostMatches(url.hostname, domain) ? null : `The site redirected outside ${domain}.`);
  return {
    kind: "live",
    async retrieve(source: DetectedSource): Promise<RetrievalOutcome> {
      try {
        await enforceRateLimit(`importer:live:${bareHost(domain)}`, LIVE_RATE);
      } catch (err) {
        if (isAppError(err) && err.code === "RATE_LIMITED") {
          return {
            ok: false,
            problem: {
              code: "rate_limited",
              message: `Too many requests to ${domain} in the last minute. Wait a moment.`,
              alternatives: [],
            },
          };
        }
        throw err;
      }
      try {
        const res = await safeFetch(source.fetchUrl, { allow, timeoutMs: 20_000, ...fetchOptions });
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
      } catch (err) {
        if (err instanceof SafeFetchError) {
          const code =
            err.code === "not_allowed"
              ? "not_allowed"
              : err.code === "blocked_address"
                ? "blocked_address"
                : "fetch_failed";
          return { ok: false, problem: { code, message: err.message, alternatives: [] } };
        }
        throw err;
      }
    },
  };
}
