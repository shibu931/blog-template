import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => import("../support/next-request"));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, updateTag: () => {} }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: async () => {},
}));

const { request } = await import("../support/next-request");
const authActions = await import("@/modules/auth/actions");
const postActions = await import("@/modules/posts/actions");
const categoryActions = await import("@/modules/categories/actions");
const tagActions = await import("@/modules/tags/actions");
const { Posts, registerPostJobs } = await import("@/modules/posts");
const { getCategoryTree } = await import("@/modules/categories");
const { invalidateSettingsCache } = await import("@/modules/settings");
const { resetMemoryRateLimitStoreForTests } = await import("@/server/rate-limit");
const { resetDatabases } = await import("../support/db");
const { makeUser, setupRbac, TEST_PASSWORD } = await import("../support/factories");

async function signInAs(roleKey: string) {
  request.reset();
  const user = await makeUser(roleKey);
  await authActions.signInAction({ identifier: user.username, password: TEST_PASSWORD }).catch(() => null);
  return user;
}

describe("content actions", () => {
  beforeEach(async () => {
    await resetDatabases();
    await setupRbac();
    invalidateSettingsCache();
    registerPostJobs();
    resetMemoryRateLimitStoreForTests();
    request.reset();
  });

  it("rejects unauthenticated requests (spec 8)", async () => {
    const id = "a".repeat(24);
    expect(await postActions.createPostAction({ title: "x" })).toMatchObject({
      ok: false,
      error: { code: "UNAUTHENTICATED" },
    });
    expect(await postActions.updatePostAction({ id, baseVersion: 0, title: "x" })).toMatchObject({
      ok: false,
      error: { code: "UNAUTHENTICATED" },
    });
    expect(await postActions.transitionPostAction({ id, action: "publish" })).toMatchObject({
      ok: false,
      error: { code: "UNAUTHENTICATED" },
    });
    expect(await postActions.searchTagsAction({ q: "" })).toMatchObject({
      ok: false,
      error: { code: "UNAUTHENTICATED" },
    });
    expect(await categoryActions.createCategoryAction({ name: "x" })).toMatchObject({
      ok: false,
      error: { code: "UNAUTHENTICATED" },
    });
  });

  it("lets an author create and submit, and hides it from another author", async () => {
    await signInAs("author");
    const created = await postActions.createPostAction({ title: "From the action", body: "Text" });
    expect(created).toMatchObject({ ok: true, data: { id: expect.any(String), version: 0 } });
    const id = created.ok ? created.data.id : "";
    // Same session, author profile now linked: the author can act on it.
    expect(await postActions.transitionPostAction({ id, action: "submit" })).toEqual({
      ok: true,
      data: { status: "pending_review" },
    });
    expect(await postActions.transitionPostAction({ id, action: "publish" })).toMatchObject({
      ok: false,
      error: { code: "FORBIDDEN" },
    });

    await signInAs("author");
    expect(await postActions.transitionPostAction({ id, action: "withdraw" })).toMatchObject({
      ok: false,
      error: { code: "NOT_FOUND" },
    });
    expect(await postActions.deletePostAction({ id })).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
    expect(await postActions.restorePostAction({ id })).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
    expect(await categoryActions.createCategoryAction({ name: "x" })).toMatchObject({
      ok: false,
      error: { code: "FORBIDDEN" },
    });
  });

  it("deletes a category, moving its posts, and a tag, unlinking it, atomically", async () => {
    await signInAs("admin");
    const a = await categoryActions.createCategoryAction({ name: "A" });
    const b = await categoryActions.createCategoryAction({ name: "B" });
    const tag = await tagActions.createTagAction({ name: "Hot" });
    if (!a.ok || !b.ok || !tag.ok) throw new Error("setup failed");
    const post = await postActions.createPostAction({ title: "P", categoryId: a.data.id, tagIds: [tag.data.id] });
    if (!post.ok) throw new Error("setup failed");

    // A category with subcategories cannot go; nothing changes.
    const child = await categoryActions.createCategoryAction({ name: "Child", parentId: a.data.id });
    expect(await categoryActions.deleteCategoryAction({ id: a.data.id, reassignTo: b.data.id })).toMatchObject({
      ok: false,
      error: { code: "UNPROCESSABLE" },
    });
    expect((await Posts().findById(post.data.id).lean())?.categoryId?.toString()).toBe(a.data.id);

    if (!child.ok) throw new Error("setup failed");
    await categoryActions.deleteCategoryAction({ id: child.data.id });
    expect(await categoryActions.deleteCategoryAction({ id: a.data.id, reassignTo: b.data.id })).toEqual({
      ok: true,
      data: { moved: 1 },
    });
    expect((await Posts().findById(post.data.id).lean())?.categoryId?.toString()).toBe(b.data.id);
    expect((await getCategoryTree()).map((c) => [c.name, c.postCount])).toEqual([["B", 1]]);

    expect(await tagActions.deleteTagAction({ id: tag.data.id })).toEqual({ ok: true, data: { affected: 1 } });
    expect((await Posts().findById(post.data.id).lean())?.tagIds).toEqual([]);
  });
});
