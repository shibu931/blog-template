import { NextResponse, type NextRequest } from "next/server";
import { sessionCookieName, sessionCookieOptions } from "@/modules/auth/shared";

/**
 * Proxy (formerly middleware) for signed-in areas only.
 *
 * - Optimistic redirect to /sign-in when there is no session cookie at all.
 * - Re-issues the cookie with a fresh max-age, so the browser cookie slides along with the
 *   server-side session expiry (cookies cannot be set while rendering Server Components).
 *
 * This is NOT authorization: a present cookie may be invalid or revoked. Pages, Server
 * Actions and route handlers validate the session through the auth DAL themselves.
 * Limited to /admin and /account so public pages stay static and proxy-free.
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

  const response = NextResponse.next();
  response.cookies.set(name, token, sessionCookieOptions(appUrl));
  return response;
}

export const config = {
  matcher: ["/admin/:path*", "/account/:path*"],
};
