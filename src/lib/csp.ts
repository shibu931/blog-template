/**
 * Content-Security-Policy builders (SECURITY.md, ARCHITECTURE.md §16.5).
 *
 * - Public pages are prerendered/cached and cannot carry a per-request nonce, so they get
 *   the BASELINE policy from next.config.ts, which allows Next's inline bootstrap scripts.
 * - /admin and /account render per request (their layouts read the session first and opt
 *   out of the static shell), so proxy.ts gives them a STRICT policy: scripts only with
 *   this request's nonce (`'strict-dynamic'` lets those scripts load Next's chunks).
 *
 * Styles keep `'unsafe-inline'` in both: Radix/shadcn set inline `style` attributes and
 * sonner injects a <style> element, and a nonce cannot cover style attributes. Style
 * injection is far less dangerous than script injection; scripts are what the nonce
 * protects. Pure and isomorphic (used by next.config.ts and proxy.ts).
 */

const SHARED = [
  "default-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  // Only the click-to-load video embeds (src/editor/embed.ts EMBED_ORIGINS) may be framed.
  "frame-src https://www.youtube-nocookie.com https://player.vimeo.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
];

function finish(directives: string[], isDev: boolean): string {
  return [...directives, ...(isDev ? [] : ["upgrade-insecure-requests"])].join("; ");
}

/** Public pages. `frame-ancestors 'self'` keeps theme preview iframes (Phase 7) possible. */
export function baselineCsp(isDev: boolean): string {
  return finish(
    [...SHARED, `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`, "frame-ancestors 'self'"],
    isDev,
  );
}

/** Signed-in areas. Dev needs 'unsafe-eval' for React's error overlay. */
export function strictCsp(nonce: string, isDev: boolean): string {
  return finish(
    [
      ...SHARED,
      `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
      "frame-ancestors 'none'",
    ],
    isDev,
  );
}

/** 128-bit random nonce, base64. */
export function generateNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes));
}

/** Path prefixes that receive the strict policy (must match proxy.ts `config.matcher`). */
export const STRICT_CSP_PREFIXES = ["/admin", "/account"] as const;
