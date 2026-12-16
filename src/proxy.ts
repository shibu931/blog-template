import { NextResponse, type NextRequest } from "next/server";
import { generateNonce, strictCsp } from "@/lib/csp";
import { sessionCookieName, sessionCookieOptions } from "@/modules/auth/shared";

/**
 * Proxy (formerly middleware) for signed-in areas only (/admin, /account).
 *
 * - Optimistic redirect to /sign-in when there is no session cookie at all.
 * - Strict, nonce-based Content-Security-Policy. The policy is set on the forwarded
 *   request so Next.js stamps the nonce onto its own scripts while rendering, and on the
 *   response for the browser (node_modules/next/dist/docs/app/guides/content-security-policy.md).
 * - Re-issues the session cookie with a fresh max-age, so the browser cookie slides along
 *   with the server-side session expiry (cookies cannot be set while rendering).
 *
 * This is NOT authorization: a present cookie may be invalid or revoked. Layouts, pages,
 * Server Actions and route handlers validate the session through the auth DAL.
 * Limited to these areas so public pages stay static and proxy-free.
 */
export function proxy(request: NextRequest): NextResponse {
  const appUrl = process.env.APP_URL ?? request.nextUrl.origin;
  const name = sessionCookieName(appUrl);
  const token = request.cookies.get(name)?.value;

  if (!token) {
    const signIn = new URL("/sign-in", request.url);
    signIn.searchParams.set("next", request.nextUrl.pathname + request.nextUrl.search);
    return NextResponse.redirect(signIn);
  }

  const csp = strictCsp(generateNonce(), process.env.NODE_ENV === "development");
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("content-security-policy", csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  response.cookies.set(name, token, sessionCookieOptions(appUrl));
  return response;
}

export const config = {
  matcher: ["/admin/:path*", "/account/:path*"],
};
