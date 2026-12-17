import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => import("../support/next-request"));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, updateTag: () => {} }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: async () => {},
}));

const { request } = await import("../support/next-request");
const authActions = await import("@/modules/auth/actions");
const importer = await import("@/modules/importer/actions");
const { ImportRecords, ImportSources } = await import("@/modules/importer");
const { resetMemoryRateLimitStoreForTests } = await import("@/server/rate-limit");
const { resetDatabases } = await import("../support/db");
const { makeUser, setupRbac, TEST_PASSWORD } = await import("../support/factories");

const ID = "0".repeat(24);
const SNAP = "https://web.archive.org/web/20150601000000/http://velvetnights.example/stories/x/";

/** Every importer action with input that would otherwise pass validation. */
const CALLS: [string, () => Promise<{ ok: boolean; error?: { code: string } }>][] = [
  ["detect", () => importer.detectSourceAction({ url: SNAP })],
  ["run", () => importer.runImportAction({ url: SNAP })],
  ["retry", () => importer.retryImportAction({ id: ID })],
  ["get", () => importer.getImportAction({ id: ID })],
  ["list", () => importer.listImportsAction({})],
  ["sources", () => importer.listSourcesAction({})],
  ["saveSource", () => importer.saveSourceAction({ name: "x", domain: "x.example" })],
  ["deleteSource", () => importer.deleteSourceAction({ id: ID })],
  ["draft", () => importer.createDraftAction({ id: ID, title: "x" })],
  ["rights", () => importer.setRightsAction({ id: ID, status: "rejected" })],
];

async function signInAs(roleKey: string) {
  const user = await makeUser(roleKey);
  await authActions.signInAction({ identifier: user.username, password: TEST_PASSWORD }).catch((e: unknown) => {
    if (!String((e as { digest?: string }).digest ?? "").startsWith("NEXT_REDIRECT")) throw e;
  });
  return user;
}

describe("importer server actions", () => {
  beforeEach(async () => {
    await resetDatabases();
    await setupRbac();
    resetMemoryRateLimitStoreForTests();
    request.reset();
  });

  it("refuse everyone but the Super Admin, before any work", async () => {
    for (const role of [null, "user", "author", "moderator", "admin"]) {
      request.reset();
      if (role) await signInAs(role);
      for (const [name, call] of CALLS) {
        const res = await call();
        expect(res.ok, `${role ?? "signed out"} → ${name}`).toBe(false);
        expect(["FORBIDDEN", "UNAUTHENTICATED"], `${role ?? "signed out"} → ${name}`).toContain(res.error?.code);
      }
    }
    expect(await ImportRecords().countDocuments()).toBe(0);
    expect(await ImportSources().countDocuments()).toBe(0);
  });

  it("let the Super Admin through, with validation", async () => {
    await signInAs("super_admin");
    expect(await importer.detectSourceAction({ url: SNAP })).toMatchObject({
      ok: true,
      data: { kind: "wayback", originalHost: "velvetnights.example" },
    });
    expect(await importer.runImportAction({ url: "ftp://example.com/x" })).toMatchObject({
      ok: false,
      error: { code: "VALIDATION" },
    });
    expect(await importer.setRightsAction({ id: ID, status: "licensed" })).toMatchObject({
      ok: false,
      error: { code: "VALIDATION" },
    });
    expect(await importer.getImportAction({ id: ID })).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
  });
});
