import { readdirSync, existsSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

vi.mock("next/headers", () => import("../support/next-request"));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, updateTag: () => {} }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: async () => {},
}));

const { request } = await import("../support/next-request");
const { defineAction, isDefinedAction } = await import("@/server/actions/define-action");
const authActions = await import("@/modules/auth/actions");
const userActions = await import("@/modules/users/actions");
const settingsActions = await import("@/modules/settings/actions");
const notificationActions = await import("@/modules/notifications/actions");
const { getSettings, invalidateSettingsCache } = await import("@/modules/settings");
const { notifyUser, Notifications } = await import("@/modules/notifications");
const { resetMemoryRateLimitStoreForTests } = await import("@/server/rate-limit");
const { resetDatabases } = await import("../support/db");
const { makeUser, setupRbac, TEST_PASSWORD } = await import("../support/factories");

const COOKIE = "session"; // APP_URL is http in tests → no __Host- prefix

/** Next's redirect() throws an error whose digest encodes the target. */
async function redirectTarget(promise: Promise<unknown>): Promise<string> {
  const err = (await promise.then(
    () => null,
    (e: unknown) => e,
  )) as { digest?: string } | null;
  const digest = err?.digest ?? "";
  if (!digest.startsWith("NEXT_REDIRECT")) throw new Error(`Expected a redirect, got ${String(err)}`);
  return digest.split(";")[2]!;
}

async function signInAs(roleKey: string) {
  const user = await makeUser(roleKey);
  await redirectTarget(authActions.signInAction({ identifier: user.username, password: TEST_PASSWORD }));
  return user;
}

describe("server actions", () => {
  beforeEach(async () => {
    await resetDatabases();
    await setupRbac();
    resetMemoryRateLimitStoreForTests();
    request.reset();
  });

  it("sign up sets the session cookie and redirects", async () => {
    const target = await redirectTarget(
      authActions.signUpAction({
        name: "Jane",
        username: "janedoe",
        email: "jane@example.com",
        password: "violet-orbit-canyon",
        website: "",
        next: "/account/security",
      }),
    );
    expect(target).toBe("/account/security");
    expect(request.cookie(COOKIE)).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(request.jar.get(COOKIE)?.options).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/" });
  });

  it("sign in never redirects off-site", async () => {
    const user = await makeUser("user");
    for (const next of ["https://evil.com", "//evil.com", "/\\evil.com"]) {
      request.reset();
      const target = await redirectTarget(
        authActions.signInAction({ identifier: user.username, password: TEST_PASSWORD, next }),
      );
      expect(target).toBe("/account");
    }
  });

  it("returns client-safe errors for bad credentials and invalid input", async () => {
    const bad = await authActions.signInAction({ identifier: "nobody", password: "whatever" });
    expect(bad).toEqual({
      ok: false,
      error: { code: "UNAUTHENTICATED", message: "Incorrect email/username or password." },
    });

    const invalid = await authActions.signUpAction({
      name: "",
      username: "x",
      email: "nope",
      password: "short",
      website: "",
    });
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) {
      expect(invalid.error.code).toBe("VALIDATION");
      expect(Object.keys(invalid.error.fieldErrors ?? {})).toEqual(
        expect.arrayContaining(["name", "username", "email", "password"]),
      );
    }
  });

  it("requires authentication for account actions (spec 8: unauthorized requests fail)", async () => {
    const result = await authActions.changePasswordAction({ currentPassword: "a", newPassword: "violet-orbit-canyon" });
    expect(result).toMatchObject({ ok: false, error: { code: "UNAUTHENTICATED" } });
    const role = await userActions.changeUserRoleAction({ userId: "a".repeat(24), roleKey: "admin" });
    expect(role).toMatchObject({ ok: false, error: { code: "UNAUTHENTICATED" } });
  });

  it("enforces permissions on admin actions", async () => {
    const target = await makeUser("user");
    await signInAs("author");
    expect(await userActions.changeUserRoleAction({ userId: target.id, roleKey: "author" })).toMatchObject({
      ok: false,
      error: { code: "FORBIDDEN" },
    });
    expect(await userActions.issuePasswordResetLinkAction({ userId: target.id })).toMatchObject({
      ok: false,
      error: { code: "FORBIDDEN" },
    });

    request.reset();
    await signInAs("admin");
    expect(await userActions.changeUserRoleAction({ userId: target.id, roleKey: "author" })).toEqual({
      ok: true,
      data: { id: target.id, roleKey: "author" },
    });
  });

  it("sign out revokes the session server-side and clears the cookie", async () => {
    await signInAs("user");
    const token = request.cookie(COOKIE)!;
    expect(await redirectTarget(authActions.signOutAction())).toBe("/");
    expect(request.cookie(COOKIE)).toBeUndefined();
    const { resolveSessionToken } = await import("@/modules/auth");
    expect(await resolveSessionToken(token)).toBeNull();
  });

  describe("defineAction", () => {
    it("masks unexpected errors", async () => {
      const action = defineAction({
        name: "test.boom",
        access: { public: true },
        input: z.object({}),
        handler: async () => {
          throw new Error("connection string mongodb://user:secret@host");
        },
      });
      expect(await action({})).toEqual({
        ok: false,
        error: { code: "INTERNAL", message: "Something went wrong. Please try again." },
      });
    });

    it("rate-limits per subject", async () => {
      const action = defineAction({
        name: "test.limited",
        access: { public: true },
        rateLimit: { limit: 2, windowMs: 60_000 },
        input: z.object({}),
        handler: async () => "ok",
      });
      expect((await action({})).ok).toBe(true);
      expect((await action({})).ok).toBe(true);
      expect(await action({})).toMatchObject({ ok: false, error: { code: "RATE_LIMITED" } });
      request.reset("198.51.100.99"); // a different client is unaffected
      expect((await action({})).ok).toBe(true);
    });

    it("checks access before validating input", async () => {
      const handler = vi.fn(async () => "ok");
      const action = defineAction({
        name: "test.perm",
        access: { permissions: ["settings.system"] },
        input: z.object({ n: z.number() }),
        handler,
      });
      expect(await action({ n: "not a number" } as unknown as { n: number })).toMatchObject({
        ok: false,
        error: { code: "UNAUTHENTICATED" },
      });
      expect(handler).not.toHaveBeenCalled();
    });
  });

  it("registration settings require settings.site", async () => {
    invalidateSettingsCache();
    expect(await settingsActions.updateAuthSettingsAction({ registrationOpen: false })).toMatchObject({
      ok: false,
      error: { code: "UNAUTHENTICATED" },
    });
    await signInAs("moderator");
    expect(await settingsActions.updateAuthSettingsAction({ registrationOpen: false })).toMatchObject({
      ok: false,
      error: { code: "FORBIDDEN" },
    });
    request.reset();
    await signInAs("admin");
    expect(await settingsActions.updateAuthSettingsAction({ registrationOpen: false })).toEqual({
      ok: true,
      data: { registrationOpen: false },
    });
    expect(await getSettings("auth")).toEqual({ registrationOpen: false });
    // Unknown keys are stripped, wrong types rejected.
    expect(await settingsActions.updateAuthSettingsAction({ registrationOpen: "yes" } as never)).toMatchObject({
      ok: false,
      error: { code: "VALIDATION" },
    });
  });

  it("marking notifications read needs a session and touches only your own", async () => {
    const other = await makeUser("author");
    await notifyUser(other.id, { type: "t", title: "Not yours" });
    expect(await notificationActions.markNotificationsReadAction({})).toMatchObject({
      ok: false,
      error: { code: "UNAUTHENTICATED" },
    });
    const me = await signInAs("author");
    await notifyUser(me.id, { type: "t", title: "Yours" });
    const theirs = await Notifications().findOne({ userId: other.id }).lean();
    expect(await notificationActions.markNotificationsReadAction({ ids: [theirs!._id.toString()] })).toEqual({
      ok: true,
      data: { updated: 0 },
    });
    expect(await notificationActions.markNotificationsReadAction({})).toEqual({ ok: true, data: { updated: 1 } });
    expect(await Notifications().countDocuments({ readAt: null })).toBe(1);
    expect(await notificationActions.markNotificationsReadAction({ ids: ["bad"] })).toMatchObject({
      ok: false,
      error: { code: "VALIDATION" },
    });
  });

  it("every exported Server Action is wrapped with defineAction", async () => {
    const modulesDir = path.resolve("src/modules");
    const files = readdirSync(modulesDir)
      .map((m) => path.join(modulesDir, m, "actions.ts"))
      .filter((f) => existsSync(f));
    expect(files.length).toBeGreaterThanOrEqual(4);
    for (const file of files) {
      const mod = (await import(/* @vite-ignore */ file)) as Record<string, unknown>;
      for (const [name, value] of Object.entries(mod)) {
        expect(isDefinedAction(value), `${path.relative(process.cwd(), file)} → ${name}`).toBe(true);
      }
    }
  });
});
