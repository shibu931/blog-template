import { beforeEach, describe, expect, it } from "vitest";
import {
  changePassword,
  isResetTokenUsable,
  issuePasswordResetLink,
  LOCKOUT,
  LoginAttempts,
  resetPasswordWithToken,
  resolveSessionToken,
  ResetTokens,
  revokeOwnSession,
  signIn,
  signOutOtherSessions,
  signUp,
} from "@/modules/auth";
import { AuditLogs } from "@/modules/audit";
import { createSession, Sessions, SESSION_REFRESH_THRESHOLD_MS, validateSessionToken } from "@/modules/sessions";
import { invalidateSettingsCache, updateSettings } from "@/modules/settings";
import { changeUserRole, suspendUser, Users } from "@/modules/users";
import { isAppError } from "@/server/errors";
import { resetMemoryRateLimitStoreForTests } from "@/server/rate-limit";
import { resetDatabases } from "../support/db";
import { actorFor, makeActor, makeUser, setupRbac, TEST_PASSWORD, testMeta } from "../support/factories";

async function errorOf(promise: Promise<unknown>) {
  const err = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  if (!isAppError(err)) throw new Error(`Expected AppError, got ${String(err)}`);
  return err;
}

const signUpInput = {
  name: "Jane Doe",
  username: "janedoe",
  email: "jane@example.com",
  password: "violet-orbit-canyon",
  website: "",
};

describe("auth service", () => {
  beforeEach(async () => {
    await resetDatabases();
    await setupRbac();
    resetMemoryRateLimitStoreForTests();
    invalidateSettingsCache();
  });

  describe("sign up", () => {
    it("creates a Registered User with a session and an audit entry", async () => {
      const result = await signUp(signUpInput, testMeta());
      expect(result.user).toMatchObject({ username: "janedoe", roleKey: "user" });
      const auth = await resolveSessionToken(result.token);
      expect(auth?.user.id).toBe(result.user.id);
      expect(auth?.actor.permissions.has("comment.create")).toBe(true);
      expect(auth?.actor.permissions.has("post.create")).toBe(false);
      expect(await AuditLogs().countDocuments({ action: "auth.signed_up" })).toBe(1);
    });

    it("cannot be used to choose a privileged role", async () => {
      const result = await signUp({ ...signUpInput, roleKey: "super_admin" }, testMeta());
      expect(result.user.roleKey).toBe("user");
    });

    it("is refused when registration is closed", async () => {
      const { actor } = await makeActor("admin");
      await updateSettings(actor, "auth", { registrationOpen: false });
      expect((await errorOf(signUp(signUpInput, testMeta()))).code).toBe("FORBIDDEN");
    });

    it("rate-limits sign-ups per IP", async () => {
      for (let i = 0; i < 5; i++) {
        await signUp({ ...signUpInput, username: `user${i}x`, email: `u${i}@example.com` }, testMeta("same-ip"));
      }
      const err = await errorOf(
        signUp({ ...signUpInput, username: "user9x", email: "u9@example.com" }, testMeta("same-ip")),
      );
      expect(err.code).toBe("RATE_LIMITED");
    });
  });

  describe("sign in", () => {
    it("accepts email or username, case-insensitively", async () => {
      const user = await makeUser("author", { email: "amy@example.com", username: "amy" });
      for (const identifier of ["amy", "AMY", "amy@example.com", " Amy@Example.com "]) {
        const result = await signIn({ identifier, password: TEST_PASSWORD }, testMeta());
        expect(result.user.id).toBe(user.id);
      }
      expect(await LoginAttempts().countDocuments({ success: true })).toBe(4);
    });

    it("gives the same error for unknown users and wrong passwords", async () => {
      await makeUser("user", { username: "known" });
      const unknown = await errorOf(signIn({ identifier: "nobody", password: TEST_PASSWORD }, testMeta()));
      const wrong = await errorOf(signIn({ identifier: "known", password: "wrong-password!" }, testMeta()));
      expect(unknown.code).toBe("UNAUTHENTICATED");
      expect(wrong.message).toBe(unknown.message);
    });

    it("never stores raw identifiers or IPs in login attempts", async () => {
      await signIn({ identifier: "secret-person@example.com", password: "x" }, testMeta()).catch(() => {});
      const doc = await LoginAttempts().findOne().lean();
      expect(JSON.stringify(doc)).not.toContain("secret-person");
    });

    it("locks an identifier after repeated failures, even with the right password", async () => {
      await makeUser("user", { username: "victim" });
      for (let i = 0; i < LOCKOUT.maxFailuresPerIdentifier; i++) {
        await errorOf(signIn({ identifier: "victim", password: "wrong-password!" }, testMeta(`ip-${i}`)));
      }
      const locked = await errorOf(signIn({ identifier: "victim", password: TEST_PASSWORD }, testMeta("fresh-ip")));
      expect(locked.code).toBe("RATE_LIMITED");
      // Later, outside the window, the account works again.
      await expect(
        signIn(
          { identifier: "victim", password: TEST_PASSWORD },
          testMeta("fresh-ip"),
          Date.now() + LOCKOUT.windowMs + 60_000,
        ),
      ).resolves.toBeTruthy();
    });

    it("locks out unknown identifiers the same way (no enumeration via lockout)", async () => {
      for (let i = 0; i < LOCKOUT.maxFailuresPerIdentifier; i++) {
        await errorOf(signIn({ identifier: "ghost", password: "x" }, testMeta(`ip-${i}`)));
      }
      expect((await errorOf(signIn({ identifier: "ghost", password: "x" }, testMeta("z")))).code).toBe("RATE_LIMITED");
    });

    it("blocks suspended accounts only after a correct password", async () => {
      const { actor } = await makeActor("admin");
      const target = await makeUser("user", { username: "suspendme" });
      await suspendUser(actor, { userId: target.id, reason: "abuse" });
      expect((await errorOf(signIn({ identifier: "suspendme", password: "wrong-pass" }, testMeta()))).code).toBe(
        "UNAUTHENTICATED",
      );
      expect((await errorOf(signIn({ identifier: "suspendme", password: TEST_PASSWORD }, testMeta()))).code).toBe(
        "FORBIDDEN",
      );
    });
  });

  describe("sessions", () => {
    it("rejects malformed, unknown and expired tokens", async () => {
      const user = await makeUser();
      expect(await resolveSessionToken(undefined)).toBeNull();
      expect(await resolveSessionToken("short")).toBeNull();
      expect(await resolveSessionToken("A".repeat(43))).toBeNull();

      const { token, record } = await createSession(user.id, { ipPrefix: null, userAgent: null });
      await Sessions().updateOne({ _id: record.id }, { $set: { expiresAt: new Date(Date.now() - 1) } });
      expect(await resolveSessionToken(token)).toBeNull();
      expect(await Sessions().countDocuments()).toBe(0);
    });

    it("stores only the token hash", async () => {
      const user = await makeUser();
      const { token } = await createSession(user.id, { ipPrefix: null, userAgent: null });
      const doc = await Sessions().findOne().lean();
      expect(JSON.stringify(doc)).not.toContain(token);
    });

    it("slides the expiry when close to expiring", async () => {
      const user = await makeUser();
      const { token, record } = await createSession(user.id, { ipPrefix: null, userAgent: null });
      expect((await validateSessionToken(token))?.refreshed).toBe(false);
      const soon = new Date(Date.now() + SESSION_REFRESH_THRESHOLD_MS - 60_000);
      await Sessions().updateOne({ _id: record.id }, { $set: { expiresAt: soon } });
      const v = await validateSessionToken(token);
      expect(v?.refreshed).toBe(true);
      expect(v!.record.expiresAt.getTime()).toBeGreaterThan(soon.getTime());
    });

    it("reflects role changes and suspension on the next request", async () => {
      const { actor: admin } = await makeActor("admin");
      const user = await makeUser("user");
      const { token } = await createSession(user.id, { ipPrefix: null, userAgent: null });
      await changeUserRole(admin, { userId: user.id, roleKey: "author" });
      expect((await resolveSessionToken(token))?.actor.permissions.has("post.create")).toBe(true);
      await suspendUser(admin, { userId: user.id, reason: "abuse" });
      expect(await resolveSessionToken(token)).toBeNull();
    });

    it("fails closed when the user's role no longer exists", async () => {
      const user = await makeUser("user");
      const { token } = await createSession(user.id, { ipPrefix: null, userAgent: null });
      await Users().updateOne({ _id: user.id }, { $set: { roleKey: "deleted_role" } });
      const auth = await resolveSessionToken(token);
      expect(auth?.actor.permissions.size).toBe(0);
    });

    it("lets users revoke only their own sessions", async () => {
      const a = await makeUser();
      const b = await makeUser();
      const sa = await createSession(a.id, { ipPrefix: null, userAgent: null });
      const sb = await createSession(b.id, { ipPrefix: null, userAgent: null });
      const actorA = await actorFor(a);
      expect((await errorOf(revokeOwnSession(actorA, sb.record.id))).code).toBe("NOT_FOUND");
      await revokeOwnSession(actorA, sa.record.id);
      expect(await resolveSessionToken(sa.token)).toBeNull();
      expect(await resolveSessionToken(sb.token)).not.toBeNull();
    });

    it("signs out other sessions but keeps the current one", async () => {
      const user = await makeUser();
      const current = await createSession(user.id, { ipPrefix: null, userAgent: null });
      const other = await createSession(user.id, { ipPrefix: null, userAgent: null });
      expect(await signOutOtherSessions(await actorFor(user), current.record.id)).toBe(1);
      expect(await resolveSessionToken(current.token)).not.toBeNull();
      expect(await resolveSessionToken(other.token)).toBeNull();
    });
  });

  describe("password change", () => {
    it("requires the current password, then revokes other sessions", async () => {
      const user = await makeUser("user", { username: "changer" });
      const actor = await actorFor(user);
      const current = await createSession(user.id, { ipPrefix: null, userAgent: null });
      const other = await createSession(user.id, { ipPrefix: null, userAgent: null });

      const bad = await errorOf(
        changePassword(
          actor,
          current.record.id,
          { currentPassword: "wrong-one", newPassword: "violet-orbit-canyon" },
          testMeta(),
        ),
      );
      expect(bad.fieldErrors).toHaveProperty("currentPassword");

      const personal = await errorOf(
        changePassword(
          actor,
          current.record.id,
          { currentPassword: TEST_PASSWORD, newPassword: "changer-rocks-123" },
          testMeta(),
        ),
      );
      expect(personal.fieldErrors).toHaveProperty("newPassword");

      await changePassword(
        actor,
        current.record.id,
        { currentPassword: TEST_PASSWORD, newPassword: "violet-orbit-canyon" },
        testMeta(),
      );
      expect(await resolveSessionToken(current.token)).not.toBeNull();
      expect(await resolveSessionToken(other.token)).toBeNull();
      await expect(
        signIn({ identifier: "changer", password: "violet-orbit-canyon" }, testMeta()),
      ).resolves.toBeTruthy();
      await expect(signIn({ identifier: "changer", password: TEST_PASSWORD }, testMeta())).rejects.toThrow();
    });
  });

  describe("admin-issued password reset", () => {
    it("issues a single-use link that resets the password and signs out everywhere", async () => {
      const { actor } = await makeActor("admin");
      const target = await makeUser("author", { username: "forgetful" });
      const session = await createSession(target.id, { ipPrefix: null, userAgent: null });

      const { url, expiresAt } = await issuePasswordResetLink(actor, target.id, testMeta());
      expect(url).toMatch(/^http:\/\/localhost:3000\/reset-password\?token=[A-Za-z0-9_-]{43}$/);
      expect(expiresAt.getTime()).toBeGreaterThan(Date.now());
      const token = new URL(url).searchParams.get("token")!;
      expect(JSON.stringify(await ResetTokens().findOne().lean())).not.toContain(token);
      expect(await isResetTokenUsable(token)).toBe(true);

      await resetPasswordWithToken({ token, newPassword: "violet-orbit-canyon" }, testMeta());
      expect(await resolveSessionToken(session.token)).toBeNull();
      expect(await isResetTokenUsable(token)).toBe(false);
      await expect(
        signIn({ identifier: "forgetful", password: "violet-orbit-canyon" }, testMeta()),
      ).resolves.toBeTruthy();

      // Single use.
      const reused = await errorOf(resetPasswordWithToken({ token, newPassword: "another-good-pass" }, testMeta()));
      expect(reused.code).toBe("VALIDATION");
    });

    it("expires links and invalidates earlier unused links", async () => {
      const { actor } = await makeActor("admin");
      const target = await makeUser("user");
      const first = new URL((await issuePasswordResetLink(actor, target.id, testMeta())).url).searchParams.get(
        "token",
      )!;
      const second = new URL((await issuePasswordResetLink(actor, target.id, testMeta())).url).searchParams.get(
        "token",
      )!;
      expect(await isResetTokenUsable(first)).toBe(false);
      expect(await isResetTokenUsable(second)).toBe(true);
      await ResetTokens().updateMany({}, { $set: { expiresAt: new Date(Date.now() - 1) } });
      expect(
        (await errorOf(resetPasswordWithToken({ token: second, newPassword: "violet-orbit-canyon" }, testMeta()))).code,
      ).toBe("VALIDATION");
    });

    it("only users who outrank the target can issue links", async () => {
      const { actor: mod } = await makeActor("moderator");
      const { actor: admin } = await makeActor("admin");
      const user = await makeUser("user");
      const otherAdmin = await makeUser("admin");
      expect((await errorOf(issuePasswordResetLink(mod, user.id, testMeta()))).code).toBe("FORBIDDEN");
      expect((await errorOf(issuePasswordResetLink(admin, otherAdmin.id, testMeta()))).code).toBe("FORBIDDEN");
    });

    it("allows only one concurrent use of a token", async () => {
      const { actor } = await makeActor("admin");
      const target = await makeUser("user");
      const token = new URL((await issuePasswordResetLink(actor, target.id, testMeta())).url).searchParams.get(
        "token",
      )!;
      const results = await Promise.allSettled([
        resetPasswordWithToken({ token, newPassword: "violet-orbit-canyon" }, testMeta("a")),
        resetPasswordWithToken({ token, newPassword: "amber-river-planet" }, testMeta("b")),
      ]);
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    });
  });
});
