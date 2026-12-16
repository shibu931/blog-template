import "server-only";
import { hmacIdentifier } from "@/server/crypto/tokens";
import { getRequestId } from "@/server/http";
import { clientIp, ipPrefix, userAgentSummary } from "@/server/http/client-info";

/** Request facts that services need for security decisions and audit, without raw PII. */
export interface RequestMeta {
  requestId: string;
  /** Keyed hash of the client IP (rate limits, lockout, audit correlation). */
  ipHash: string | null;
  /** Network prefix for the sessions list ("203.0.113.0/24"). */
  ipPrefix: string | null;
  /** "Chrome on Windows". */
  userAgent: string;
}

export function requestMetaFromHeaders(headers: Headers): RequestMeta {
  const ip = clientIp(headers);
  return {
    requestId: getRequestId(headers),
    ipHash: ip ? hmacIdentifier("ip", ip) : null,
    ipPrefix: ipPrefix(ip),
    userAgent: userAgentSummary(headers.get("user-agent")),
  };
}
