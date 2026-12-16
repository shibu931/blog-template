import "server-only";
import { isIP } from "node:net";

/**
 * Client IP as reported by the platform. On Vercel, `x-forwarded-for` is set by the edge
 * and its first entry is the client address; other proxies must be configured to do the
 * same. Returns null when absent or malformed.
 */
export function clientIp(headers: Headers): string | null {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const candidate = forwarded || headers.get("x-real-ip")?.trim() || null;
  return candidate && isIP(candidate) ? candidate : null;
}

/**
 * Network prefix for display/storage where a full address is unnecessary:
 * IPv4 → /24 ("203.0.113.0/24"), IPv6 → /48.
 */
export function ipPrefix(ip: string | null): string | null {
  if (!ip) return null;
  if (isIP(ip) === 4) {
    const parts = ip.split(".");
    return `${parts.slice(0, 3).join(".")}.0/24`;
  }
  if (isIP(ip) === 6) {
    const expanded = expandIpv6(ip);
    return `${expanded.slice(0, 3).join(":")}::/48`;
  }
  return null;
}

function expandIpv6(ip: string): string[] {
  const [head = "", tail = ""] = ip.split("::");
  const h = head ? head.split(":") : [];
  const t = tail ? tail.split(":") : [];
  const fill = ip.includes("::") ? Array(8 - h.length - t.length).fill("0") : [];
  return [...h, ...fill, ...t].map((g) => g.toLowerCase().replace(/^0+(?=.)/, ""));
}

/** Short, non-identifying device summary for the sessions list, e.g. "Chrome on Windows". */
export function userAgentSummary(ua: string | null): string {
  if (!ua) return "Unknown device";
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /OPR\//.test(ua)
      ? "Opera"
      : /Firefox\//.test(ua)
        ? "Firefox"
        : /Chrome\//.test(ua)
          ? "Chrome"
          : /Safari\//.test(ua)
            ? "Safari"
            : "Browser";
  const os = /Windows/.test(ua)
    ? "Windows"
    : /Android/.test(ua)
      ? "Android"
      : /iPhone|iPad/.test(ua)
        ? "iOS"
        : /Mac OS X/.test(ua)
          ? "macOS"
          : /Linux/.test(ua)
            ? "Linux"
            : "unknown OS";
  return `${browser} on ${os}`;
}
