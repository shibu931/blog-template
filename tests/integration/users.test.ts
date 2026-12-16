import { beforeEach, describe, expect, it } from "vitest";
import { ZodError } from "zod";
import { AuditLogs } from "@/modules/audit";
import { createSession, Sessions } from "@/modules/sessions";
import {
  changeUserRole,
  createUser,
  getUserById,
  liftExpiredSuspension,
  suspendUser,
  unsuspendUser,
  updateOwnProfile,
  Users,
} from "@/modules/users";
import { isAppError } from "@/server/errors";
import { resetDatabases } from "../support/db";
import { actorFor, makeActor, makeUser, setupRbac } from "../support/factories";

async function codeOf(promise: Promise<unknown>): Promise<string> {
  const err = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  if (err instanceof ZodError) return "VALIDATION";
  return isAppError(err) ? err.code : `not AppError: ${String(err)}`;
}

describe("users service", () => {
  beforeEach(async () => {
    await resetDatabases();
    await setupRbac();
  });

  describe("createUser", () => {
    it("creates a user without exposing the password hash", async () => {
      const user = await makeUser("author", { email: "Jane@Example.com", username: "jane" });
      expect(user).toMatchObject({ email: "jane@example.com", username: "jane", roleKey: "author", status: "active" });
      expect(Object.keys(user)).not.toContain("passwordHash");
      const raw = await Users().findById(user.id).lean();
      expect(raw).not.toHaveProperty("passwordHash"); // select: false by default
    });

    it("reports duplicate email and username as field errors", async () => {
      await makeUser("user", { email: "dup@example.com", username: "dupuser" });
      const e1 = await makeUser("user", { email: "dup@example.com", username: "other1" }).catch((e: unknown) => e);
      expect(isAppError(e1) && e1.fieldErrors).toEqual({ email: ["An account with this email already exists."] });
      const e2 = await makeUser("user", { email: "other@example.com", username: "dupuser" }).catch((e: unknown) => e);
      expect(isAppError(e2) && e2.fieldErrors).toEqual({ username: ["This username is taken."] });
    });

    it("rejects unknown roles", async () => {
      expect(await codeOf(makeUser("nonexistent_role"))).toBe("VALIDATION");
    });

    it("lets an admin create lower roles but not admins", async () => {
      const { actor } = await makeActor("admin");
      const input = { email: "n@example.com", username: "newbie", name: "N", password: "violet-orbit-canyon" };
      await expect(createUser({ ...input, roleKey: "author" }, { actor })).resolves.toMatchObject({
        roleKey: "author",
      });
      expect(
        await codeOf(
          createUser({ ...input, username: "newbie2", email: "n2@example.com", roleKey: "admin" }, { actor }),
        ),
      ).toBe("FORBIDDEN");
    });
  });

  describe("changeUserRole", () => {
    it("admin can promote a user to moderator, with an audit entry", async () => {
      const { actor } = await makeActor("admin");
      const target = await makeUser("user");
      const updated = await changeUserRole(actor, { userId: target.id, roleKey: "moderator" });
      expect(updated.roleKey).toBe("moderator");
      const audit = await AuditLogs().findOne({ action: "user.role_changed", targetId: target.id }).lean();
      expect(audit?.changes).toEqual({ roleKey: ["user", "moderator"] });
    });

    it("admin cannot make admins, touch other admins, or change their own role", async () => {
      const { user: adminUser, actor } = await makeActor("admin");
      const otherAdmin = await makeUser("admin");
      const target = await makeUser("user");
      expect(await codeOf(changeUserRole(actor, { userId: target.id, roleKey: "admin" }))).toBe("FORBIDDEN");
      expect(await codeOf(changeUserRole(actor, { userId: otherAdmin.id, roleKey: "user" }))).toBe("FORBIDDEN");
      expect(await codeOf(changeUserRole(actor, { userId: adminUser.id, roleKey: "super_admin" }))).toBe("FORBIDDEN");
    });

    it("moderators and authors cannot change roles at all", async () => {
      const target = await makeUser("user");
      for (const role of ["moderator", "author", "user"]) {
        const { actor } = await makeActor(role);
        expect(await codeOf(changeUserRole(actor, { userId: target.id, roleKey: "author" })), role).toBe("FORBIDDEN");
      }
    });

    it("super admin can create admins", async () => {
      const { actor } = await makeActor("super_admin");
      const target = await makeUser("user");
      await expect(changeUserRole(actor, { userId: target.id, roleKey: "admin" })).resolves.toMatchObject({
        roleKey: "admin",
      });
    });

    it("protects the last active super admin from demotion and suspension", async () => {
      const only = await makeUser("super_admin");
      // An acting super admin that is not stored (e.g. created via CLI elsewhere) keeps the stored count at 1.
      const acting = { ...(await actorFor(only)), userId: "0".repeat(24) };
      expect(await codeOf(changeUserRole(acting, { userId: only.id, roleKey: "admin" }))).toBe("UNPROCESSABLE");
      expect(await codeOf(suspendUser(acting, { userId: only.id, reason: "test" }))).toBe("UNPROCESSABLE");
      expect((await getUserById(only.id))?.roleKey).toBe("super_admin");

      // With a second active super admin, demotion is allowed.
      const second = await makeUser("super_admin");
      await expect(
        changeUserRole(await actorFor(second), { userId: only.id, roleKey: "admin" }),
      ).resolves.toMatchObject({
        roleKey: "admin",
      });
    });

    it("validates input", async () => {
      const { actor } = await makeActor("super_admin");
      expect(await codeOf(changeUserRole(actor, { userId: "not-an-id", roleKey: "user" }))).toBe("VALIDATION");
      expect(await codeOf(changeUserRole(actor, { userId: "a".repeat(24), roleKey: "user" }))).toBe("NOT_FOUND");
    });
  });

  describe("suspension", () => {
    it("suspends, revokes all sessions, and audits; unsuspend restores", async () => {
      const { actor } = await makeActor("admin");
      const target = await makeUser("author");
      await createSession(target.id, { ipPrefix: null, userAgent: null });
      await createSession(target.id, { ipPrefix: null, userAgent: null });

      const suspended = await suspendUser(actor, { userId: target.id, reason: "Spam campaign" });
      expect(suspended.status).toBe("suspended");
      expect(suspended.suspension?.reason).toBe("Spam campaign");
      expect(await Sessions().countDocuments({ userId: target.id })).toBe(0);
      const audit = await AuditLogs().findOne({ action: "user.suspended" }).lean();
      expect(audit?.meta).toMatchObject({ sessionsRevoked: 2 });

      const restored = await unsuspendUser(actor, target.id);
      expect(restored).toMatchObject({ status: "active", suspension: null });
    });

    it("moderators cannot suspend accounts; nobody can suspend themselves", async () => {
      const target = await makeUser("user");
      const { actor: mod } = await makeActor("moderator");
      expect(await codeOf(suspendUser(mod, { userId: target.id, reason: "test" }))).toBe("FORBIDDEN");
      const { user: admin, actor } = await makeActor("admin");
      expect(await codeOf(suspendUser(actor, { userId: admin.id, reason: "test" }))).toBe("FORBIDDEN");
    });

    it("rejects end dates in the past and lifts expired timed suspensions", async () => {
      const { actor } = await makeActor("admin");
      const target = await makeUser("user");
      expect(
        await codeOf(suspendUser(actor, { userId: target.id, reason: "test", until: new Date(Date.now() - 1000) })),
      ).toBe("VALIDATION");

      await suspendUser(actor, { userId: target.id, reason: "cool off", until: new Date(Date.now() + 60_000) });
      expect(await liftExpiredSuspension(target.id)).toBeNull(); // not yet expired
      expect(await liftExpiredSuspension(target.id, new Date(Date.now() + 120_000))).toMatchObject({
        status: "active",
      });
    });
  });

  it("updates one's own profile only", async () => {
    const { user, actor } = await makeActor("user");
    const updated = await updateOwnProfile(actor, { name: "  New Name " });
    expect(updated.name).toBe("New Name");
    expect((await getUserById(user.id))?.name).toBe("New Name");
    expect(await codeOf(updateOwnProfile(actor, { name: "<script>" }))).toBe("VALIDATION");
  });
});
