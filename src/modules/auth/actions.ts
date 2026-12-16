"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { safeRedirectPath } from "@/lib/safe-redirect";
import { revokeSessionByToken } from "@/modules/sessions";
import { changePasswordSchema, objectIdSchema, resetPasswordSchema, signInSchema, signUpSchema } from "@/modules/users";
import { defineAction } from "@/server/actions/define-action";
import { clearSessionCookie, readSessionToken, setSessionCookie } from "./dal";
import {
  changePassword,
  resetPasswordWithToken,
  revokeOwnSession,
  signIn,
  signOutOtherSessions,
  signUp,
} from "./service";

const nextField = { next: z.string().max(512).optional() };

export const signUpAction = defineAction({
  name: "auth.signUp",
  access: { public: true },
  rateLimit: { limit: 10, windowMs: 60 * 60_000 },
  input: z.intersection(signUpSchema, z.object(nextField)),
  handler: async ({ input, meta }) => {
    const { token } = await signUp(input, meta);
    await setSessionCookie(token);
    redirect(safeRedirectPath(input.next));
  },
});

export const signInAction = defineAction({
  name: "auth.signIn",
  access: { public: true },
  rateLimit: { limit: 30, windowMs: 5 * 60_000 },
  input: signInSchema.extend(nextField),
  handler: async ({ input, meta }) => {
    const { token } = await signIn(input, meta);
    await setSessionCookie(token);
    redirect(safeRedirectPath(input.next));
  },
});

export const signOutAction = defineAction({
  name: "auth.signOut",
  access: { public: true },
  input: z.object({}).optional(),
  handler: async () => {
    const token = await readSessionToken();
    if (token) await revokeSessionByToken(token);
    await clearSessionCookie();
    redirect("/");
  },
});

export const changePasswordAction = defineAction({
  name: "auth.changePassword",
  access: { authenticated: true },
  input: changePasswordSchema,
  handler: async ({ input, auth, meta }) => {
    await changePassword(auth.actor, auth.session.id, input, meta);
    return { changed: true as const };
  },
});

export const resetPasswordAction = defineAction({
  name: "auth.resetPassword",
  access: { public: true },
  rateLimit: { limit: 10, windowMs: 15 * 60_000 },
  input: resetPasswordSchema,
  handler: async ({ input, meta }) => {
    await resetPasswordWithToken(input, meta);
    // Any session in this browser belonged to whoever was signed in before; drop it.
    await clearSessionCookie();
    redirect("/sign-in?reset=1");
  },
});

export const revokeSessionAction = defineAction({
  name: "auth.revokeSession",
  access: { authenticated: true },
  input: z.object({ sessionId: objectIdSchema }),
  handler: async ({ input, auth }) => {
    if (input.sessionId === auth.session.id) {
      // Revoking the current session is signing out.
      const token = await readSessionToken();
      if (token) await revokeSessionByToken(token);
      await clearSessionCookie();
      redirect("/sign-in");
    }
    await revokeOwnSession(auth.actor, input.sessionId);
    return { revoked: true as const };
  },
});

export const signOutOtherSessionsAction = defineAction({
  name: "auth.signOutOthers",
  access: { authenticated: true },
  input: z.object({}).optional(),
  handler: async ({ auth }) => ({ revoked: await signOutOtherSessions(auth.actor, auth.session.id) }),
});
