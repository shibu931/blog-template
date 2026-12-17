import { beforeEach, describe, expect, it } from "vitest";
import { ensureAuthorForUser } from "@/modules/authors";
import {
  clearAutosave,
  createPost,
  getAutosave,
  getPostForEditor,
  registerPostJobs,
  saveAutosave,
  updatePost,
} from "@/modules/posts";
import type { Actor } from "@/modules/rbac";
import { invalidateSettingsCache } from "@/modules/settings";
import { resetDatabases } from "../support/db";
import { makeActor, setupRbac } from "../support/factories";

const p = (text: string, marks?: unknown[]) => ({
  type: "paragraph",
  content: [{ type: "text", text, ...(marks ? { marks } : {}) }],
});
const doc = (...content: unknown[]) => ({ type: "doc", content });

async function writer(role = "author"): Promise<Actor> {
  const { user, actor } = await makeActor(role);
  const author = await ensureAuthorForUser(user.id);
  return { ...actor, authorId: author.id };
}

async function saveWith(actor: Actor, id: string, changes: Record<string, unknown>) {
  const post = await getPostForEditor(actor, id);
  return updatePost(actor, {
    id,
    baseVersion: post.version,
    title: post.title,
    subtitle: post.subtitle,
    slug: post.slug,
    excerpt: post.excerpt,
    categoryId: post.categoryId,
    tagIds: post.tags.map((t) => t.id),
    visibility: post.visibility,
    seo: post.seo,
    source: post.source,
    ...changes,
  });
}

describe("rich document saves", () => {
  beforeEach(async () => {
    await resetDatabases();
    await setupRbac();
    invalidateSettingsCache();
    registerPostJobs();
  });

  it("stores a rich document and returns it to the editor", async () => {
    const author = await writer();
    const body = doc(
      { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Intro" }] },
      p("Hello ", undefined),
      { type: "codeBlock", attrs: { language: "typescript" }, content: [{ type: "text", text: "const a = 1;" }] },
      { type: "callout", attrs: { tone: "warning" }, content: [p("Careful")] },
      { type: "embed", attrs: { provider: "youtube", id: "dQw4w9WgXcQ" } },
    );
    const { id } = await createPost(author, { title: "Rich", doc: body });
    const view = await getPostForEditor(author, id);
    expect(view.doc.content.map((b) => b.type)).toEqual(["heading", "paragraph", "codeBlock", "callout", "embed"]);
    expect(view.derived.toc).toEqual([{ id: "intro", level: 2, text: "Intro" }]);
  });

  it("rejects unknown nodes, unsafe links and bad embed ids", async () => {
    const author = await writer();
    const bad = [
      doc({ type: "script", content: [] }),
      doc(p("x", [{ type: "link", attrs: { href: "javascript:alert(1)" } }])),
      doc({ type: "embed", attrs: { provider: "youtube", id: "nope" } }),
      doc({ type: "embed", attrs: { provider: "evil", id: "dQw4w9WgXcQ" } }),
    ];
    for (const d of bad) {
      await expect(createPost(author, { title: "Bad", doc: d })).rejects.toMatchObject({ code: "VALIDATION" });
    }
  });

  it("needs post.htmlBlock for new custom HTML and sanitizes what it keeps", async () => {
    const author = await writer("author");
    const admin = await writer("admin");
    const html = doc({
      type: "htmlBlock",
      attrs: { html: '<p onclick="x()">Hi <script>alert(1)</script><a href="javascript:alert(1)">x</a></p>' },
    });
    await expect(createPost(author, { title: "Html", doc: html })).rejects.toMatchObject({ code: "VALIDATION" });

    const { id } = await createPost(admin, { title: "Html", doc: html });
    const view = await getPostForEditor(admin, id);
    const block = view.doc.content[0];
    expect(block?.type).toBe("htmlBlock");
    const stored = block?.type === "htmlBlock" ? block.attrs.html : "";
    expect(stored).toContain("Hi");
    expect(stored).not.toMatch(/script|onclick|javascript:/i);
  });

  it("lets an author keep a custom HTML block an admin added, but not add another", async () => {
    const author = await writer("author");
    const admin = await writer("admin");
    const block = { type: "htmlBlock", attrs: { html: "<p>Admin note</p>" } };
    const { id } = await createPost(author, { title: "Mine", doc: doc(p("Text")) });
    // The admin edits the author's post (admins may edit any post).
    await saveWith(admin, id, { doc: doc(p("Text"), block) });
    const keep = await getPostForEditor(author, id);
    await saveWith(author, id, { doc: doc(p("Edited"), block), baseVersion: keep.version });
    await expect(
      saveWith(author, id, { doc: doc(p("Edited"), block, { type: "htmlBlock", attrs: { html: "<p>New</p>" } }) }),
    ).rejects.toMatchObject({ code: "VALIDATION" });
  });
});

describe("autosave", () => {
  beforeEach(async () => {
    await resetDatabases();
    await setupRbac();
    invalidateSettingsCache();
    registerPostJobs();
  });

  const input = (id: string, baseVersion: number, text: string) => ({
    id,
    baseVersion,
    title: "Draft",
    subtitle: "",
    excerpt: "",
    doc: doc(p(text)),
  });

  it("stores one recovery draft per user, separate from the post and its revisions", async () => {
    const author = await writer();
    const { id } = await createPost(author, { title: "Draft", doc: doc(p("saved")) });
    await saveAutosave(author, input(id, 0, "first"));
    await saveAutosave(author, input(id, 0, "second"));

    const recovered = await getAutosave(author, id);
    expect(recovered).toMatchObject({ stale: false, title: "Draft" });
    expect(recovered?.doc.content[0]).toMatchObject({ content: [{ text: "second" }] });

    const view = await getPostForEditor(author, id);
    expect(view.body).toBe("saved");
    expect(view.revisionCount).toBe(1);
  });

  it("ignores an autosave that was in flight when the post was saved", async () => {
    const author = await writer();
    const { id } = await createPost(author, { title: "Draft", doc: doc(p("saved")) });
    const current = await getPostForEditor(author, id);
    await saveWith(author, id, { doc: doc(p("newer")), baseVersion: current.version });
    // An autosave started from the old version arrives after the save.
    await saveAutosave(author, input(id, current.version, "late"));
    expect(await getAutosave(author, id)).toBeNull();
  });

  it("is flagged stale once the post moves on, and cleared by a clear", async () => {
    const author = await writer();
    const { id } = await createPost(author, { title: "Draft", doc: doc(p("saved")) });
    await saveAutosave(author, input(id, 0, "unsaved"));
    await saveWith(author, id, { doc: doc(p("newer")) });
    expect((await getAutosave(author, id))?.stale).toBe(true);
    await clearAutosave(author, id);
    expect(await getAutosave(author, id)).toBeNull();
  });

  it("is private to its owner and follows edit permission", async () => {
    const author = await writer();
    const other = await writer();
    const { id } = await createPost(author, { title: "Private", doc: doc(p("secret")) });
    await expect(saveAutosave(other, input(id, 0, "x"))).rejects.toMatchObject({ code: "NOT_FOUND" });
    await saveAutosave(author, input(id, 0, "mine"));
    await expect(getAutosave(other, id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("validates the document like a save", async () => {
    const author = await writer();
    const { id } = await createPost(author, { title: "Draft", doc: doc(p("saved")) });
    await expect(saveAutosave(author, { ...input(id, 0, "x"), doc: doc({ type: "script" }) })).rejects.toMatchObject({
      code: "VALIDATION",
    });
  });

  it("still reports edit conflicts for stale document saves", async () => {
    const author = await writer();
    const { id } = await createPost(author, { title: "Draft", doc: doc(p("one")) });
    await saveWith(author, id, { doc: doc(p("two")) });
    await expect(saveWith(author, id, { doc: doc(p("three")), baseVersion: 0 })).rejects.toMatchObject({
      code: "CONFLICT",
    });
  });
});
