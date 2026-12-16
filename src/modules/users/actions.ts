"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { issuePasswordResetLink, revokeUserSessions } from "@/modules/auth";
import { defineAction } from "@/server/actions/define-action";
import {
  changeRoleSchema,
  objectIdSchema,
  setEditorModeSchema,
  suspendUserSchema,
  updateProfileSchema,
} from "./schemas";
import { changeUserRole, setEditorMode, suspendUser, unsuspendUser, updateOwnProfile } from "./service";

/**
 * User actions. Admin-facing actions are ready for the user-management UI (Phase 6);
 * services enforce rank and last-Super-Admin rules on top of the coarse permission gate.
 */

export const updateProfileAction = defineAction({
  name: "users.updateProfile",
  access: { authenticated: true },
  input: updateProfileSchema,
  handler: async ({ input, auth }) => {
    const user = await updateOwnProfile(auth.actor, input);
    revalidatePath("/account");
    return { name: user.name };
  },
});

export const setEditorModeAction = defineAction({
  name: "users.setEditorMode",
  access: { authenticated: true },
  input: setEditorModeSchema,
  handler: async ({ input, auth }) => ({ mode: await setEditorMode(auth.actor, input) }),
});

export const changeUserRoleAction = defineAction({
  name: "users.changeRole",
  access: { permissions: ["user.manage"] },
  input: changeRoleSchema,
  handler: async ({ input, auth }) => {
    const user = await changeUserRole(auth.actor, input);
    return { id: user.id, roleKey: user.roleKey };
  },
});

export const suspendUserAction = defineAction({
  name: "users.suspend",
  access: { permissions: ["user.suspend"] },
  input: suspendUserSchema,
  handler: async ({ input, auth }) => {
    const user = await suspendUser(auth.actor, input);
    return { id: user.id, status: user.status };
  },
});

export const unsuspendUserAction = defineAction({
  name: "users.unsuspend",
  access: { permissions: ["user.suspend"] },
  input: z.object({ userId: objectIdSchema }),
  handler: async ({ input, auth }) => {
    const user = await unsuspendUser(auth.actor, input.userId);
    return { id: user.id, status: user.status };
  },
});

export const issuePasswordResetLinkAction = defineAction({
  name: "users.issueResetLink",
  access: { permissions: ["user.manage"] },
  rateLimit: { limit: 20, windowMs: 60 * 60_000 },
  input: z.object({ userId: objectIdSchema }),
  handler: async ({ input, auth, meta }) => issuePasswordResetLink(auth.actor, input.userId, meta),
});

export const revokeUserSessionsAction = defineAction({
  name: "users.revokeSessions",
  access: { permissions: ["user.manage"] },
  input: z.object({ userId: objectIdSchema }),
  handler: async ({ input, auth }) => ({ revoked: await revokeUserSessions(auth.actor, input.userId) }),
});
