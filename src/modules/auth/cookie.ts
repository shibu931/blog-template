/**
 * Session cookie settings. Shared by server code and proxy.ts, so this file must stay
 * free of Node-only imports.
 *
 * Over HTTPS the `__Host-` prefix pins the cookie to this exact host, path "/" and Secure.
 * Plain-HTTP local development cannot use that prefix, so it falls back to "session".
 */
export const SESSION_MAX_AGE_SECONDS = 30 * 24 * 3600;

export function sessionCookieName(appUrl: string): string {
  return appUrl.startsWith("https://") ? "__Host-session" : "session";
}

export function sessionCookieOptions(appUrl: string) {
  return {
    httpOnly: true,
    secure: appUrl.startsWith("https://"),
    sameSite: "lax" as const,
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  };
}
