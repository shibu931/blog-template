import "server-only";
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";

/** Request id for log correlation: Vercel's id when present, otherwise a fresh UUID. */
export function getRequestId(headers: Headers): string {
  const candidate = headers.get("x-vercel-id") ?? headers.get("x-request-id");
  return candidate && /^[\w:.-]{1,128}$/.test(candidate) ? candidate : randomUUID();
}

/** Constant-time string comparison (hashes first so lengths never leak). */
export function safeEqual(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

/** Checks `Authorization: Bearer <secret>`. */
export function hasBearerSecret(headers: Headers, secret: string): boolean {
  const auth = headers.get("authorization") ?? "";
  const match = /^Bearer (.+)$/.exec(auth);
  return match?.[1] !== undefined && safeEqual(match[1], secret);
}

/**
 * CSRF defense for mutating route handlers that rely on cookies (Server Actions already
 * get an equivalent check from Next.js). Requires the Origin header to match the app origin.
 */
export function isSameOrigin(headers: Headers, appUrl: string): boolean {
  const origin = headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).origin === new URL(appUrl).origin;
  } catch {
    return false;
  }
}
