import { beforeEach, describe, expect, it } from "vitest";
import {
  createCategory,
  deleteCategory,
  flattenTree,
  getCategoryByPath,
  getCategoryTree,
  moveCategory,
  reorderCategory,
  updateCategory,
} from "@/modules/categories";
import { createTag, deleteTag, listTags, searchTags, updateTag } from "@/modules/tags";
import { withTransaction } from "@/server/db/transaction";
import { resetDatabases } from "../support/db";
import { makeActor, setupRbac } from "../support/factories";

const forbidden = { code: "FORBIDDEN" };

describe("categories", () => {
  beforeEach(async () => {
    await resetDatabases();
    await setupRbac();
  });

  it("builds a nested tree with paths and breadcrumbs, ordered among siblings", async () => {
    const { actor } = await makeActor("admin");
    const tech = await createCategory(actor, { name: "Technology" });
    const ai = await createCategory(actor, { name: "AI & ML", parentId: tech.id });
    await createCategory(actor, { name: "Web", parentId: tech.id });
    await createCategory(actor, { name: "Life" });

    expect(ai).toMatchObject({
      slug: "ai-and-ml",
      path: "technology/ai-and-ml",
      depth: 1,
      breadcrumb: ["Technology", "AI & ML"],
    });
    const tree = await getCategoryTree();
    expect(tree.map((n) => n.name)).toEqual(["Technology", "Life"]);
    expect(tree[0]!.children.map((n) => n.name)).toEqual(["AI & ML", "Web"]);
    expect(flattenTree(tree).map((n) => n.path)).toEqual([
      "technology",
      "technology/ai-and-ml",
      "technology/web",
      "life",
    ]);

    await reorderCategory(actor, { id: ai.id, direction: "down" });
    expect((await getCategoryTree())[0]!.children.map((n) => n.name)).toEqual(["Web", "AI & ML"]);
    // No-op at the edge.
    await reorderCategory(actor, { id: ai.id, direction: "down" });
    expect((await getCategoryTree())[0]!.children.map((n) => n.name)).toEqual(["Web", "AI & ML"]);
  });

  it("keeps slugs unique among siblings only", async () => {
    const { actor } = await makeActor("admin");
    const a = await createCategory(actor, { name: "A" });
    const b = await createCategory(actor, { name: "B" });
    await createCategory(actor, { name: "News", parentId: a.id });
    await createCategory(actor, { name: "News", parentId: b.id });
    await expect(createCategory(actor, { name: "News", parentId: a.id })).rejects.toMatchObject({
      fieldErrors: { slug: [expect.any(String)] },
    });
  });

  it("rewrites descendant paths when a category is renamed or moved", async () => {
    const { actor } = await makeActor("admin");
    const tech = await createCategory(actor, { name: "Technology" });
    const ai = await createCategory(actor, { name: "AI", parentId: tech.id });
    const llm = await createCategory(actor, { name: "LLMs", parentId: ai.id });
    await updateCategory(actor, { id: tech.id, name: "Tech", slug: "tech" });
    expect((await getCategoryByPath("tech/ai/llms"))?.breadcrumb).toEqual(["Tech", "AI", "LLMs"]);

    const science = await createCategory(actor, { name: "Science" });
    await moveCategory(actor, { id: ai.id, parentId: science.id });
    expect(await getCategoryByPath("tech/ai/llms")).toBeNull();
    expect((await getCategoryByPath("science/ai/llms"))?.id).toBe(llm.id);
  });

  it("prevents cycles and enforces the depth limit", async () => {
    const { actor } = await makeActor("admin");
    const l0 = await createCategory(actor, { name: "L0" });
    const l1 = await createCategory(actor, { name: "L1", parentId: l0.id });
    const l2 = await createCategory(actor, { name: "L2", parentId: l1.id });
    const l3 = await createCategory(actor, { name: "L3", parentId: l2.id });

    await expect(moveCategory(actor, { id: l0.id, parentId: l2.id })).rejects.toMatchObject({ code: "UNPROCESSABLE" });
    await expect(moveCategory(actor, { id: l1.id, parentId: l1.id })).rejects.toMatchObject({ code: "UNPROCESSABLE" });
    await expect(createCategory(actor, { name: "L4", parentId: l3.id })).rejects.toMatchObject({
      code: "UNPROCESSABLE",
    });
    // Moving a two-level subtree under a depth-2 node would reach depth 4.
    const other = await createCategory(actor, { name: "Other" });
    const otherChild = await createCategory(actor, { name: "Child", parentId: other.id });
    expect(otherChild.depth).toBe(1);
    await expect(moveCategory(actor, { id: other.id, parentId: l2.id })).rejects.toMatchObject({
      code: "UNPROCESSABLE",
    });
    await moveCategory(actor, { id: other.id, parentId: l1.id });
    expect((await getCategoryByPath("l0/l1/other/child"))?.depth).toBe(3);
  });

  it("deletes only leaves without posts", async () => {
    const { actor } = await makeActor("admin");
    const parent = await createCategory(actor, { name: "Parent" });
    const child = await createCategory(actor, { name: "Child", parentId: parent.id });
    await expect(withTransaction((s) => deleteCategory(actor, parent.id, 0, s))).rejects.toMatchObject({
      code: "UNPROCESSABLE",
    });
    await expect(withTransaction((s) => deleteCategory(actor, child.id, 2, s))).rejects.toMatchObject({
      code: "UNPROCESSABLE",
    });
    await withTransaction((s) => deleteCategory(actor, child.id, 0, s));
    expect(flattenTree(await getCategoryTree()).map((c) => c.name)).toEqual(["Parent"]);
  });

  it("requires category.manage", async () => {
    const { actor } = await makeActor("moderator");
    await expect(createCategory(actor, { name: "X" })).rejects.toMatchObject(forbidden);
  });
});

describe("tags", () => {
  beforeEach(async () => {
    await resetDatabases();
    await setupRbac();
  });

  it("creates case-insensitively unique tags, searches by prefix and pages", async () => {
    const { actor } = await makeActor("admin");
    const ts = await createTag(actor, { name: "TypeScript" });
    expect(ts.slug).toBe("typescript");
    await expect(createTag(actor, { name: "typescript" })).rejects.toMatchObject({
      fieldErrors: { name: [expect.any(String)] },
    });
    await createTag(actor, { name: "Types", slug: "types" });
    await createTag(actor, { name: "Rust" });
    expect((await searchTags("TYP")).map((t) => t.name).sort()).toEqual(["TypeScript", "Types"]);
    expect(await searchTags(".*")).toEqual([]);
    expect((await listTags(actor, { sort: "createdAt", dir: "asc" })).items.map((t) => t.name)).toEqual([
      "TypeScript",
      "Types",
      "Rust",
    ]);

    await updateTag(actor, { id: ts.id, name: "TS", slug: "ts" });
    expect((await searchTags("ts")).map((t) => t.name)).toEqual(["TS"]);
    await withTransaction((s) => deleteTag(actor, ts.id, s));
    expect((await searchTags("ts")).length).toBe(0);
  });

  it("requires tag.manage to manage but not to search", async () => {
    const { actor } = await makeActor("author");
    await expect(createTag(actor, { name: "x" })).rejects.toMatchObject(forbidden);
    await expect(listTags(actor, { sort: "createdAt", dir: "asc" })).rejects.toMatchObject(forbidden);
  });
});
