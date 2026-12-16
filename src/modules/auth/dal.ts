import "server-only";
import { cookies, headers } from "next/headers";
import { connection } from "next/server";
import { cache } from "react";
import { env } from "@/env";
import { getRole, type Actor, type Permission } from "@/modules/rbac";
import { validateSessionToken, type SessionRecord } from "@/modules/sessions";
import { getUserById, liftExpiredSuspension, type UserDTO } from "@/modules/users";
import { errors } from "@/server/errors";
import { sessionCookieName, sessionCookieOptions } from "./cookie";
import { requestMetaFromHeaders, type RequestMeta } from "./request-meta";

/**
 * Data Access Layer for authentication (Next.js "DAL" pattern).
 *
 * Every page, Server Action and route handler that needs the current user goes through
 * these functions. They read the cookie and validate the session against the database
 * on each request (memoized per request with React `cache`). Proxy only performs
 * optimistic redirects and is never trusted for authorization.
 */
export interface AuthContext {
  actor: Actor;
  user: UserDTO;
  session: SessionRecord;
}

/** Resolve a raw session token to an auth context, or null. Exported for tests. */
export async function resolveSessionToken(token: string | undefined): Promise<AuthContext | null> {
  if (!token) return null;
  const validated = await validateSessionToken(token);
  if (!validated) return null;

  let user = await getUserById(validated.record.userId);
  if (!user) return null;
  if (user.status === "suspended") {
    user = await liftExpiredSuspension(user.id);
    if (!user) return null;
  }

  const role = await getRole(user.roleKey);
  const actor: Actor = {
    userId: user.id,
    roleKey: user.roleKey,
    // A missing role fails closed: signed in, but with no permissions.
    rank: role?.rank ?? 0,
    permissions: role?.permissions ?? new Set<Permission>(),
    authorId: user.authorId,
  };
  return { actor, user, session: validated.record };
}

/** The current auth context, or null for guests. Memoized per request. */
export const getAuth = cache(async (): Promise<AuthContext | null> => {
  // Request-bound: never prefetched or prerendered, and it reads the clock (session expiry).
  await connection();
  const store = await cookies();
  return resolveSessionToken(store.get(sessionCookieName(env().APP_URL))?.value);
});

/** Throws UNAUTHENTICATED for guests. */
export async function requireAuth(): Promise<AuthContext> {
  const auth = await getAuth();
  if (!auth) throw errors.unauthenticated();
  return auth;
}

/** Throws UNAUTHENTICATED / FORBIDDEN. */
export async function requirePermission(...permissions: Permission[]): Promise<AuthContext> {
  const auth = await requireAuth();
  if (!permissions.every((p) => auth.actor.permissions.has(p))) throw errors.forbidden();
  return auth;
}

export const getRequestMeta = cache(async (): Promise<RequestMeta> => requestMetaFromHeaders(await headers()));

/** Server Actions / Route Handlers only (cookies cannot be set while rendering). */
export async function setSessionCookie(token: string): Promise<void> {
  const appUrl = env().APP_URL;
  (await cookies()).set(sessionCookieName(appUrl), token, sessionCookieOptions(appUrl));
}

export async function clearSessionCookie(): Promise<void> {
  const appUrl = env().APP_URL;
  (await cookies()).set(sessionCookieName(appUrl), "", { ...sessionCookieOptions(appUrl), maxAge: 0 });
}

export async function readSessionToken(): Promise<string | undefined> {
  return (await cookies()).get(sessionCookieName(env().APP_URL))?.value;
}
