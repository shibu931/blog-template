import "server-only";
import { lookup } from "node:dns/promises";
import { isBlockedIp } from "@/server/ssrf";

export interface ExternalResult {
  ok: boolean;
  status: number | null;
  detail: string;
}

const TIMEOUT_MS = 8000;

/**
 * Checks one external URL without letting a post author aim the server at internal
 * services (SSRF): http(s) on the default ports only, every address the host resolves to
 * must be public, redirects are not followed. Known limit: DNS is resolved separately from
 * the request, so a rebinding host could still slip through; the checker only reads a status
 * code and never returns or stores a response body.
 */
export async function checkExternalUrl(raw: string): Promise<ExternalResult> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, status: null, detail: "Not a valid address." };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:")
    return { ok: true, status: null, detail: "Skipped (not http/https)." };
  if (url.port && url.port !== "80" && url.port !== "443")
    return { ok: true, status: null, detail: "Skipped (non-standard port)." };
  if (url.username || url.password) return { ok: true, status: null, detail: "Skipped (credentials in address)." };
  try {
    const addrs = await lookup(url.hostname, { all: true });
    if (addrs.length === 0 || addrs.some((a) => isBlockedIp(a.address))) {
      return { ok: true, status: null, detail: "Skipped (not a public address)." };
    }
  } catch {
    return { ok: false, status: null, detail: "Host not found." };
  }
  for (const method of ["HEAD", "GET"] as const) {
    try {
      const res = await fetch(url, {
        method,
        redirect: "manual",
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { "user-agent": "BlogLinkChecker/1.0", ...(method === "GET" ? { range: "bytes=0-0" } : {}) },
      });
      void res.body?.cancel();
      if (method === "HEAD" && (res.status === 405 || res.status === 501)) continue;
      // Auth walls and rate limits mean the page exists; only genuinely missing or failing pages are broken.
      const restricted = res.status === 401 || res.status === 403 || res.status === 429;
      return {
        ok: res.status < 400 || restricted,
        status: res.status,
        detail: res.status >= 400 && !restricted ? `HTTP ${res.status}` : "",
      };
    } catch (err) {
      if (method === "HEAD") continue;
      const timedOut = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
      return { ok: false, status: null, detail: timedOut ? "Timed out." : "Could not connect." };
    }
  }
  return { ok: false, status: null, detail: "No response." };
}
