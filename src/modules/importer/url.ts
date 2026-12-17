/**
 * Pure URL handling for the Story Importer: Wayback parsing, source detection and the
 * normalized form used for duplicate-URL checks. No network access here.
 */

export const WAYBACK_HOST = "web.archive.org";

export interface WaybackRef {
  /** 4–14 digit snapshot timestamp (YYYYMMDDhhmmss, possibly truncated). */
  timestamp: string;
  /** Original page address, with scheme. */
  originalUrl: string;
  /** Canonical snapshot address, as shown to people. */
  snapshotUrl: string;
  /** Raw archived bytes without the Wayback toolbar or rewritten links (`id_` flag). */
  rawUrl: string;
}

const WAYBACK_PATH = /^\/web\/(\d{4,14})([a-z]{2}_|\*)?\/(.+)$/i;

/** Parses a Wayback snapshot address; null when it is not one (or names no snapshot). */
export function parseWayback(input: string): WaybackRef | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  if (url.hostname.toLowerCase() !== WAYBACK_HOST && url.hostname.toLowerCase() !== "wayback.archive.org") return null;
  // The original URL is everything after the timestamp, including its own query string.
  const rest = url.pathname + url.search;
  const m = rest.match(WAYBACK_PATH);
  if (!m || m[2] === "*") return null;
  let original = m[3]!;
  if (/^https?:\/[^/]/i.test(original)) original = original.replace(/^(https?):\//i, "$1://"); // collapsed "//"
  if (!/^https?:\/\//i.test(original)) original = `http://${original}`;
  let originalUrl: URL;
  try {
    originalUrl = new URL(original);
  } catch {
    return null;
  }
  if (originalUrl.protocol !== "http:" && originalUrl.protocol !== "https:") return null;
  const timestamp = m[1]!;
  const orig = originalUrl.toString();
  return {
    timestamp,
    originalUrl: orig,
    snapshotUrl: `https://${WAYBACK_HOST}/web/${timestamp}/${orig}`,
    rawUrl: `https://${WAYBACK_HOST}/web/${timestamp}id_/${orig}`,
  };
}

/** Wayback addresses inside archived pages (links to other parts) → the original address. */
export function unwrapWayback(href: string): string {
  return parseWayback(href)?.originalUrl ?? href;
}

/** Host without "www.", lowercase. */
export function bareHost(host: string): string {
  return host.toLowerCase().replace(/^www\./, "");
}

/** Whether `host` is `domain` or a subdomain of it. */
export function hostMatches(host: string, domain: string): boolean {
  const h = bareHost(host);
  const d = bareHost(domain);
  return h === d || h.endsWith(`.${d}`);
}

/**
 * Normalized original address for duplicate checks: scheme and "www." ignored, lowercase
 * host, no fragment, no trailing slash, tracking parameters dropped, query sorted.
 */
export function normalizeSourceUrl(input: string): string {
  const url = new URL(input);
  const params = [...url.searchParams.entries()]
    .filter(([k]) => !/^(utm_|fbclid$|gclid$|ref$|replytocom$)/i.test(k))
    .sort(([a], [b]) => a.localeCompare(b));
  const query = params.length ? `?${new URLSearchParams(params).toString()}` : "";
  const path = url.pathname.replace(/\/+$/, "") || "/";
  return `${bareHost(url.hostname)}${url.port ? `:${url.port}` : ""}${path}${query}`;
}

export type UrlProblem = "invalid" | "protocol" | "credentials" | "port" | "ip_literal" | "wayback_no_snapshot";

/** Basic shape checks shared by every source; network-level checks happen at fetch time. */
export function checkUrlShape(input: string): UrlProblem | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return "invalid";
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return "protocol";
  if (url.username || url.password) return "credentials";
  if (url.port && url.port !== "80" && url.port !== "443") return "port";
  // Literal IPs are never a story site; refusing them early avoids any private-address guesswork.
  if (/^\[.*\]$/.test(url.hostname) || /^\d{1,3}(\.\d{1,3}){3}$/.test(url.hostname)) return "ip_literal";
  const host = url.hostname.toLowerCase();
  if ((host === WAYBACK_HOST || host === "wayback.archive.org") && !parseWayback(input)) return "wayback_no_snapshot";
  return null;
}

export const URL_PROBLEM_MESSAGES: Record<UrlProblem, string> = {
  invalid: "That is not a valid web address.",
  protocol: "Only http:// and https:// addresses can be imported.",
  credentials: "Addresses with a user name or password are not accepted.",
  port: "Only the standard web ports (80 and 443) are allowed.",
  ip_literal: "Use the site's domain name, not an IP address.",
  wayback_no_snapshot:
    "That archive address names no snapshot. Open the page in the Wayback Machine and copy the address of the snapshot itself (…/web/<timestamp>/…).",
};
