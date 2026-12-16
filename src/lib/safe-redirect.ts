/**
 * Sanitize a post-login redirect target taken from user input (e.g. `?next=`).
 * Only same-site absolute paths are allowed; anything else (other origins, protocol-
 * relative "//host", backslash tricks, control characters) falls back to `fallback`.
 */
export function safeRedirectPath(target: unknown, fallback = "/account"): string {
  if (typeof target !== "string" || target.length === 0 || target.length > 512) return fallback;
  if (!target.startsWith("/") || target.startsWith("//") || target.startsWith("/\\")) return fallback;
  if (/[\u0000-\u001f\\]/.test(target)) return fallback;
  try {
    const url = new URL(target, "http://local.invalid");
    if (url.origin !== "http://local.invalid") return fallback;
    return url.pathname + url.search + url.hash;
  } catch {
    return fallback;
  }
}
