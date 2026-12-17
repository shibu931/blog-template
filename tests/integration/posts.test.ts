import { Types } from "mongoose";
import { beforeEach, describe, expect, it } from "vitest";
import { AuditLogs } from "@/modules/audit";
import { ensureAuthorForUser } from "@/modules/authors";
import { Categories, createCategory, getCategoriesByIds } from "@/modules/categories";
import { Notifications } from "@/modules/notifications";
import {
  addEditorialNote,
  applyTransition,
  compareRevisions,
  countPostsByStatus,
  createPost,
  deletePost,
  getPostForEditor,
  getPublicPostBySlug,
  listPostsForAdmin,
  listPublicPosts,
  listRevisions,
  publishDueScheduledPosts,
  Posts,
  reassignCategoryPosts,
  registerPostJobs,
  removeTagFromPosts,
  restorePost,
  restoreRevision,
  updatePost,
} from "@/modules/posts";
import type { Actor } from "@/modules/rbac";
import { Redirects } from "@/modules/redirects";
import { invalidateSettingsCache, updateSettings } from "@/modules/settings";
import { createTag, getTagsByIds } from "@/modules/tags";
import { withTransaction } from "@/server/db/transaction";
import { Jobs } from "@/server/jobs/model";
import { resetDatabases } from "../support/db";
import { makeActor, setupRbac } from "../support/factories";

const HOUR = 3_600_000;
const notFound = { code: "NOT_FOUND" };
const forbidden = { code: "FORBIDDEN" };

/** An actor whose author profile exists (as `getAuth` would load it after the first post). */
async function writer(role = "author"): Promise<Actor> {
  const { user, actor } = await makeActor(role);
  const author = await ensureAuthorForUser(user.id);
  return { ...actor, authorId: author.id };
}

const listQuery = { sort: "updatedAt", dir: "desc" } as const;

async function draft(actor: Actor, overrides: Record<string, unknown> = {}) {
  return createPost(actor, {
    title: "Hello world",
    body: "First paragraph.\n\n## Part one\n\nMore text.",
    ...overrides,
  });
}

async function editorView(actor: Actor, id: string) {
  return getPostForEditor(actor, id);
}

/** Saves the current working copy with changes, using the live version for concurrency. */
async function save(actor: Actor, id: string, changes: Record<string, unknown>) {
  const p = await editorView(actor, id);
  return updatePost(actor, {
    id,
    baseVersion: p.version,
    title: p.title,
    subtitle: p.subtitle,
    slug: p.slug,
    excerpt: p.excerpt,
    body: p.body,
    categoryId: p.categoryId,
    tagIds: p.tags.map((t) => t.id),
    visibility: p.visibility,
    seo: p.seo,
    source: p.source,
    ...changes,
  });
}

/** Author writes, submits; moderator approves; author publishes. */
async function publishedPost(author: Actor, moderator: Actor, overrides: Record<string, unknown> = {}) {
  const { id } = await draft(author, overrides);
  await applyTransition(author, { id, action: "submit" });
  await applyTransition(moderator, { id, action: "approve" });
  await applyTransition(author, { id, action: "publish" });
  return id;
}

describe("posts", () => {
  beforeEach(async () => {
    await resetDatabases();
    await setupRbac();
    invalidateSettingsCache();
    registerPostJobs();
  });

  describe("drafts", () => {
    it("creates a draft with an author profile, a unique slug and the first revision", async () => {
      const author = await writer();
      const a = await draft(author);
      const b = await draft(author);
      const [pa, pb] = await Promise.all([editorView(author, a.id), editorView(author, b.id)]);
      expect(pa).toMatchObject({ status: "draft", slug: "hello-world", revisionCount: 1, live: null, isOwner: true });
      expect(pb.slug).toBe("hello-world-2");
      expect(pa.derived).toMatchObject({ wordCount: 6, toc: [{ id: "part-one", level: 2, text: "Part one" }] });
      expect(pa.body).toBe("First paragraph.\n\n## Part one\n\nMore text.");
      expect(pa.actions.sort()).toEqual(["archive", "submit"]);
      expect(await AuditLogs().countDocuments({ action: "post.created" })).toBe(2);
    });

    it("rejects a taken explicit slug and unknown taxonomy", async () => {
      const author = await writer();
      await draft(author, { slug: "taken" });
      await expect(draft(author, { slug: "taken" })).rejects.toMatchObject({
        code: "VALIDATION",
        fieldErrors: { slug: [expect.any(String)] },
      });
      await expect(draft(author, { categoryId: new Types.ObjectId().toString() })).rejects.toMatchObject({
        fieldErrors: { categoryId: [expect.any(String)] },
      });
      await expect(draft(author, { tagIds: [new Types.ObjectId().toString()] })).rejects.toMatchObject({
        fieldErrors: { tagIds: [expect.any(String)] },
      });
    });

    it("requires post.create", async () => {
      const { actor: user } = await makeActor("user");
      await expect(draft(user)).rejects.toMatchObject(forbidden);
    });

    it("records a revision only when content changes, and rejects stale saves", async () => {
      const author = await writer();
      const { id } = await draft(author);
      const same = await save(author, id, {});
      expect(same).toMatchObject({ version: 0, revisionCreated: false });

      const changed = await save(author, id, { body: "Rewritten body." });
      expect(changed).toMatchObject({ version: 1, revisionCreated: true });
      expect((await listRevisions(author, id)).map((r) => [r.number, r.reason])).toEqual([
        [2, "save"],
        [1, "create"],
      ]);

      // Someone else's save in between: version 0 is stale now.
      await expect(updatePost(author, { id, baseVersion: 0, title: "Late", body: "x" })).rejects.toMatchObject({
        code: "CONFLICT",
      });
    });
  });

  describe("spec 1: authors cannot reach other authors' private drafts", () => {
    it("hides, and refuses every operation on, another author's draft", async () => {
      const alice = await writer();
      const bob = await writer();
      const { id } = await draft(alice);

      await expect(getPostForEditor(bob, id)).rejects.toMatchObject(notFound);
      await expect(updatePost(bob, { id, baseVersion: 0, title: "Mine now", body: "" })).rejects.toMatchObject(
        notFound,
      );
      await expect(applyTransition(bob, { id, action: "submit" })).rejects.toMatchObject(notFound);
      await expect(addEditorialNote(bob, { id, text: "hi" })).rejects.toMatchObject(notFound);
      await expect(deletePost(bob, id)).rejects.toMatchObject(notFound);
      await expect(listRevisions(bob, id)).rejects.toMatchObject(notFound);

      expect((await listPostsForAdmin(bob, listQuery)).items).toHaveLength(0);
      expect((await listPostsForAdmin(alice, listQuery)).items.map((p) => p.id)).toEqual([id]);
      expect((await countPostsByStatus(bob)).all).toBe(0);
      // Filters cannot widen the scope.
      expect((await listPostsForAdmin(bob, { ...listQuery, authorId: alice.authorId! })).items).toHaveLength(0);
      expect((await Posts().findById(id).lean())?.title).toBe("Hello world");
    });

    it("lets editors with post.read.any see it, but only the owner submits it", async () => {
      const alice = await writer();
      const { actor: moderator } = await makeActor("moderator");
      const { id } = await draft(alice);
      const view = await getPostForEditor(moderator, id);
      expect(view.can.edit).toBe(false);
      expect(view.actions).toEqual([]);
      await expect(applyTransition(moderator, { id, action: "submit" })).rejects.toMatchObject(forbidden);
    });
  });

  describe("workflow and spec 3: unapproved content never appears publicly", () => {
    it("runs draft → review → approved → published, visible only at the end", async () => {
      const author = await writer();
      const { actor: moderator } = await makeActor("moderator");
      const { id } = await draft(author);
      const isPublic = async () => (await getPublicPostBySlug("hello-world")).kind === "post";

      expect(await isPublic()).toBe(false);
      await expect(applyTransition(author, { id, action: "publish" })).rejects.toMatchObject(forbidden);

      await applyTransition(author, { id, action: "submit", note: "Ready" });
      expect(await isPublic()).toBe(false);
      // Content is locked while in review.
      await expect(save(author, id, { title: "Sneaky" })).rejects.toMatchObject(forbidden);
      await expect(applyTransition(author, { id, action: "approve" })).rejects.toMatchObject(forbidden);

      await expect(applyTransition(moderator, { id, action: "reject", note: "" })).rejects.toThrow();
      await applyTransition(moderator, { id, action: "reject", note: "Needs sources" });
      expect((await editorView(author, id)).status).toBe("rejected");
      await applyTransition(author, { id, action: "submit" });
      await applyTransition(moderator, { id, action: "approve" });
      expect(await isPublic()).toBe(false);

      await applyTransition(author, { id, action: "publish" });
      const result = await getPublicPostBySlug("hello-world");
      expect(result).toMatchObject({ kind: "post", post: { title: "Hello world", path: "/content/hello-world" } });
      expect((await listPublicPosts()).map((p) => p.id)).toEqual([id]);

      const view = await editorView(author, id);
      // Newest first; only transitions with a note leave one.
      expect(view.notes.map((n) => n.kind)).toEqual(["reject", "submit"]);
      expect(view.notes.find((n) => n.kind === "reject")?.text).toBe("Needs sources");
      expect(await Notifications().countDocuments({ type: { $in: ["post.rejected", "post.approved"] } })).toBe(2);
      expect(await AuditLogs().countDocuments({ action: "post.published" })).toBe(1);
    });

    it("keeps the published copy while an edit waits for review", async () => {
      const author = await writer();
      const { actor: moderator } = await makeActor("moderator");
      const id = await publishedPost(author, moderator);

      await save(author, id, { title: "Hello again", body: "Unreviewed text." });
      const view = await editorView(author, id);
      expect(view.status).toBe("draft");
      expect(view.live).toMatchObject({ isPublic: true, matchesWorkingCopy: false });

      const pub = await getPublicPostBySlug("hello-world");
      expect(pub.kind === "post" && pub.post.title).toBe("Hello world");
      expect(JSON.stringify(pub)).not.toContain("Unreviewed");
    });

    it("lets admins publish directly and honours the workflow settings", async () => {
      const { actor: admin } = await makeActor("admin");
      const adminWriter = { ...admin, authorId: (await ensureAuthorForUser(admin.userId)).id };
      const { id } = await draft(adminWriter);
      await applyTransition(adminWriter, { id, action: "publish" });
      expect((await getPublicPostBySlug("hello-world")).kind).toBe("post");

      // Review off: authors publish their own posts.
      await updateSettings(admin, "workflow", { requireReview: false, publishOnApprove: false });
      const author = await writer();
      const own = await draft(author, { title: "Direct" });
      await applyTransition(author, { id: own.id, action: "publish" });
      expect((await getPublicPostBySlug("direct")).kind).toBe("post");

      // Publish on approve.
      await updateSettings(admin, "workflow", { requireReview: true, publishOnApprove: true });
      const { actor: moderator } = await makeActor("moderator");
      const reviewed = await draft(author, { title: "Reviewed" });
      await applyTransition(author, { id: reviewed.id, action: "submit" });
      expect(await applyTransition(moderator, { id: reviewed.id, action: "approve" })).toEqual({ status: "published" });
      expect((await getPublicPostBySlug("reviewed")).kind).toBe("post");
    });

    it("hides flagged posts until the flag is lifted", async () => {
      const author = await writer();
      const { actor: moderator } = await makeActor("moderator");
      const id = await publishedPost(author, moderator);
      await applyTransition(moderator, { id, action: "flag", note: "Reported as spam" });
      expect((await getPublicPostBySlug("hello-world")).kind).toBe("missing");
      expect((await editorView(author, id)).can.edit).toBe(false);
      await applyTransition(moderator, { id, action: "unflag" });
      expect((await editorView(author, id)).status).toBe("published");
      expect((await getPublicPostBySlug("hello-world")).kind).toBe("post");
      expect(await Notifications().countDocuments({ type: "post.flagged" })).toBe(1);
    });

    it("lists unlisted posts nowhere but serves them by link", async () => {
      const author = await writer();
      const { actor: moderator } = await makeActor("moderator");
      await publishedPost(author, moderator, { visibility: "unlisted" });
      expect(await listPublicPosts()).toEqual([]);
      expect((await getPublicPostBySlug("hello-world")).kind).toBe("post");
    });
  });

  describe("spec 4: scheduled content publishes correctly", () => {
    it("becomes public exactly at its time, then the job settles the status", async () => {
      const { actor: admin } = await makeActor("admin");
      const editor = { ...admin, authorId: (await ensureAuthorForUser(admin.userId)).id };
      const { id } = await draft(editor);
      const now = new Date();
      const at = new Date(now.getTime() + 2 * HOUR);

      await expect(
        applyTransition(editor, { id, action: "schedule", scheduledAt: new Date(now.getTime() + 10_000) }, now),
      ).rejects.toMatchObject({ code: "VALIDATION" });
      await expect(
        applyTransition(
          editor,
          { id, action: "schedule", scheduledAt: new Date(now.getTime() + 400 * 86_400_000) },
          now,
        ),
      ).rejects.toMatchObject({ code: "VALIDATION" });

      await applyTransition(editor, { id, action: "schedule", scheduledAt: at }, now);
      expect((await editorView(editor, id)).status).toBe("scheduled");
      const job = await Jobs().findOne({ name: "posts.publishScheduled" }).lean();
      expect(job).toMatchObject({
        payload: { postId: id },
        runAt: at,
        dedupeKey: `posts.publishScheduled:${id}:${at.getTime()}`,
      });

      const before = new Date(at.getTime() - 1);
      expect((await getPublicPostBySlug("hello-world", before)).kind).toBe("missing");
      expect(await listPublicPosts({}, before)).toEqual([]);
      // Visible from the scheduled instant, even before any job ran (daily cron on Hobby).
      expect((await getPublicPostBySlug("hello-world", at)).kind).toBe("post");
      expect((await listPublicPosts({}, at)).map((p) => p.id)).toEqual([id]);

      // The job/sweep records it once, whatever the number of runs.
      expect(await publishDueScheduledPosts(before)).toBe(0);
      expect(await publishDueScheduledPosts(at)).toBe(1);
      expect(await publishDueScheduledPosts(at)).toBe(0);
      const post = await Posts().findById(id).lean();
      expect(post).toMatchObject({ status: "published", scheduledAt: null });
      expect(post?.live?.publishedAt).toEqual(at);
      expect(await AuditLogs().countDocuments({ action: "post.published", "meta.scheduled": true })).toBe(1);
    });

    it("can be cancelled before its time", async () => {
      const { actor: admin } = await makeActor("admin");
      const editor = { ...admin, authorId: (await ensureAuthorForUser(admin.userId)).id };
      const { id } = await draft(editor);
      const now = new Date();
      await applyTransition(editor, { id, action: "schedule", scheduledAt: new Date(now.getTime() + HOUR) }, now);
      await applyTransition(editor, { id, action: "unschedule" }, now);
      expect((await editorView(editor, id)).status).toBe("approved");
      expect((await getPublicPostBySlug("hello-world", new Date(now.getTime() + 2 * HOUR))).kind).toBe("missing");
      expect(await publishDueScheduledPosts(new Date(now.getTime() + 2 * HOUR))).toBe(0);
    });

    it("settles a due schedule before any other transition", async () => {
      const { actor: admin } = await makeActor("admin");
      const editor = { ...admin, authorId: (await ensureAuthorForUser(admin.userId)).id };
      const { id } = await draft(editor);
      const now = new Date();
      const at = new Date(now.getTime() + HOUR);
      await applyTransition(editor, { id, action: "schedule", scheduledAt: at }, now);
      // After its time, "unschedule" is no longer possible: the post is already live.
      await expect(
        applyTransition(editor, { id, action: "unschedule" }, new Date(at.getTime() + 1000)),
      ).rejects.toMatchObject(forbidden);
      expect((await Posts().findById(id).lean())?.status).toBe("published");
    });
  });

  describe("spec 9: archived and deleted posts", () => {
    it("archive removes the public copy; unarchive restarts as a draft", async () => {
      const author = await writer();
      const { actor: moderator } = await makeActor("moderator");
      const id = await publishedPost(author, moderator);
      await applyTransition(author, { id, action: "archive" });
      expect((await getPublicPostBySlug("hello-world")).kind).toBe("missing");
      expect(await listPublicPosts()).toEqual([]);
      await applyTransition(author, { id, action: "unarchive" });
      expect((await editorView(author, id)).status).toBe("draft");
      expect((await getPublicPostBySlug("hello-world")).kind).toBe("missing");
    });

    it("soft-deletes into the trash and restores as a non-public draft", async () => {
      const author = await writer();
      const { actor: moderator } = await makeActor("moderator");
      const { actor: admin } = await makeActor("admin");
      const id = await publishedPost(author, moderator);

      // Authors cannot delete a post that has been published.
      await expect(deletePost(author, id)).rejects.toMatchObject(forbidden);
      await deletePost(admin, id);
      expect((await getPublicPostBySlug("hello-world")).kind).toBe("missing");
      await expect(getPostForEditor(author, id)).rejects.toMatchObject(notFound);
      expect((await listPostsForAdmin(admin, listQuery)).items).toHaveLength(0);
      expect((await listPostsForAdmin(admin, { ...listQuery, trash: true })).items.map((p) => p.id)).toEqual([id]);
      await expect(listPostsForAdmin(author, { ...listQuery, trash: true })).rejects.toMatchObject(forbidden);
      // The slug stays reserved while in the trash.
      expect((await draft(author)).id).not.toBe(id);
      expect((await Posts().findById(id).lean())?.slug).toBe("hello-world");

      await expect(restorePost(author, id)).rejects.toMatchObject(notFound);
      await restorePost(admin, id);
      const view = await editorView(author, id);
      expect(view).toMatchObject({ status: "draft", live: null, deletedAt: null });
      expect((await getPublicPostBySlug("hello-world")).kind).toBe("missing");
    });

    it("lets authors trash their own unpublished drafts", async () => {
      const author = await writer();
      const { id } = await draft(author);
      await deletePost(author, id);
      expect((await countPostsByStatus(author)).all).toBe(0);
    });
  });

  describe("slugs and redirects", () => {
    it("moves the public URL only on publish and redirects the old one", async () => {
      const { actor: admin } = await makeActor("admin");
      const editor = { ...admin, authorId: (await ensureAuthorForUser(admin.userId)).id };
      const { id } = await draft(editor);
      await applyTransition(editor, { id, action: "publish" });

      await save(editor, id, { slug: "new-home" });
      expect((await getPublicPostBySlug("hello-world")).kind).toBe("post");
      expect((await getPublicPostBySlug("new-home")).kind).toBe("missing");

      await applyTransition(editor, { id, action: "publish" });
      expect(await getPublicPostBySlug("hello-world")).toEqual({
        kind: "redirect",
        to: "/content/new-home",
        permanent: true,
      });
      expect((await getPublicPostBySlug("new-home")).kind).toBe("post");

      // Moving back removes the redirect from the restored URL and points the other one back.
      await save(editor, id, { slug: "hello-world" });
      await applyTransition(editor, { id, action: "publish" });
      expect((await getPublicPostBySlug("hello-world")).kind).toBe("post");
      expect(await getPublicPostBySlug("new-home")).toEqual({
        kind: "redirect",
        to: "/content/hello-world",
        permanent: true,
      });
      expect(await Redirects().countDocuments()).toBe(1);
    });

    it("does not let another post take a published or redirected URL", async () => {
      const { actor: admin } = await makeActor("admin");
      const editor = { ...admin, authorId: (await ensureAuthorForUser(admin.userId)).id };
      const first = await draft(editor);
      await applyTransition(editor, { id: first.id, action: "publish" });
      await save(editor, first.id, { slug: "moved" });
      await applyTransition(editor, { id: first.id, action: "publish" });

      const second = await draft(editor, { title: "Other" });
      // "hello-world" redirects to the first post: taken.
      await expect(save(editor, second.id, { slug: "hello-world" })).rejects.toMatchObject({
        fieldErrors: { slug: [expect.any(String)] },
      });
      await expect(save(editor, second.id, { slug: "moved" })).rejects.toMatchObject({
        fieldErrors: { slug: [expect.any(String)] },
      });
      expect((await draft(editor, { title: "Hello world" })).id).toBeTruthy();
      const auto = await Posts().find({}, { slug: 1 }).lean();
      expect(new Set(auto.map((p) => p.slug)).size).toBe(auto.length);
    });
  });

  describe("revisions", () => {
    it("compares two revisions and restores one as a new revision", async () => {
      const author = await writer();
      const { id } = await draft(author, { body: "The quick brown fox." });
      await save(author, id, { title: "Hello there", body: "The slow brown fox jumps." });

      const revisions = await listRevisions(author, id);
      expect(revisions.map((r) => [r.number, r.isHead])).toEqual([
        [2, true],
        [1, false],
      ]);
      const diff = await compareRevisions(author, id, revisions[1]!.id, revisions[0]!.id);
      expect(diff.fields).toEqual([{ label: "Title", from: "Hello world", to: "Hello there" }]);
      expect(diff.body.filter((p) => p.kind === "removed").map((p) => p.value.trim())).toContain("quick");
      expect(diff.body.filter((p) => p.kind === "added").map((p) => p.value.trim())).toContain("slow");

      // Authors lack post.revision.restore; admins have it.
      const view = await editorView(author, id);
      await expect(
        restoreRevision(author, { id, revisionId: revisions[1]!.id, baseVersion: view.version }),
      ).rejects.toMatchObject(forbidden);
      const { actor: admin } = await makeActor("admin");
      await restoreRevision(admin, { id, revisionId: revisions[1]!.id, baseVersion: view.version });
      const after = await listRevisions(author, id);
      expect(after[0]).toMatchObject({ number: 3, reason: "restore", restoredFrom: 1, isHead: true });
      expect((await editorView(author, id)).body).toBe("The quick brown fox.");
      // History is intact.
      expect(after).toHaveLength(3);
      await expect(
        restoreRevision(admin, { id, revisionId: revisions[1]!.id, baseVersion: view.version }),
      ).rejects.toMatchObject({ code: "CONFLICT" });
    });
  });

  describe("series and content warnings", () => {
    it("are revisioned, published with the live copy and restorable", async () => {
      const admin = await writer("admin");
      const { id } = await draft(admin, {
        series: { title: "The Lake House", part: 1 },
        contentWarnings: ["violence", "sexual_content", "violence"],
      });
      let view = await editorView(admin, id);
      expect(view.series).toEqual({ title: "The Lake House", part: 1 });
      expect(view.contentWarnings).toEqual(["sexual_content", "violence"]); // fixed order, no duplicates

      await applyTransition(admin, { id, action: "publish" });
      const live = await getPublicPostBySlug("hello-world");
      expect(live.kind === "post" && [live.post.series, live.post.contentWarnings]).toEqual([
        { title: "The Lake House", part: 1 },
        ["sexual_content", "violence"],
      ]);

      // Changing only the warnings is a content change: new revision, live copy untouched.
      await save(admin, id, { series: { title: "The Lake House", part: 2 }, contentWarnings: [] });
      view = await editorView(admin, id);
      expect(view.revisionCount).toBe(2);
      const revisions = await listRevisions(admin, id);
      const diff = await compareRevisions(admin, id, revisions[1]!.id, revisions[0]!.id);
      expect(diff.fields).toEqual([
        { label: "Series", from: "The Lake House, part 1", to: "The Lake House, part 2" },
        { label: "Content warnings", from: "Explicit sexual content, Violence", to: "None" },
      ]);
      const stillLive = await getPublicPostBySlug("hello-world");
      expect(stillLive.kind === "post" && stillLive.post.contentWarnings).toEqual(["sexual_content", "violence"]);

      await restoreRevision(admin, { id, revisionId: revisions[1]!.id, baseVersion: view.version });
      view = await editorView(admin, id);
      expect([view.series.part, view.contentWarnings]).toEqual([1, ["sexual_content", "violence"]]);
    });

    it("rejects unknown warnings and invalid part numbers", async () => {
      const admin = await writer("admin");
      await expect(draft(admin, { contentWarnings: ["gore"] })).rejects.toThrow();
      await expect(draft(admin, { series: { title: "S", part: 0 } })).rejects.toThrow();
      expect(await Posts().countDocuments()).toBe(0);
    });

    it("posts saved before the fields existed read as empty and keep their hash", async () => {
      const admin = await writer("admin");
      const { id } = await draft(admin);
      await Posts().updateOne({ _id: id }, { $unset: { series: 1, contentWarnings: 1 } });
      const view = await editorView(admin, id);
      expect([view.series, view.contentWarnings]).toEqual([{ title: "", part: null }, []]);
      // Saving the same content creates no revision.
      const res = await save(admin, id, {});
      expect(res.revisionCreated).toBe(false);
    });
  });

  describe("taxonomy", () => {
    it("filters by category subtree, keeps counts and reassigns on category delete", async () => {
      const { actor: admin } = await makeActor("admin");
      const editor = { ...admin, authorId: (await ensureAuthorForUser(admin.userId)).id };
      const tech = await createCategory(admin, { name: "Technology" });
      const ai = await createCategory(admin, { name: "AI", parentId: tech.id });
      const life = await createCategory(admin, { name: "Life" });
      const tag = await createTag(admin, { name: "Featured" });

      const inAi = await draft(editor, { title: "Robots", categoryId: ai.id, tagIds: [tag.id] });
      await draft(editor, { title: "Gardens", categoryId: life.id });
      await applyTransition(editor, { id: inAi.id, action: "publish" });

      const titles = async (categoryId: string) =>
        (await listPostsForAdmin(admin, { ...listQuery, categoryId })).items.map((p) => p.title);
      expect(await titles(tech.id)).toEqual(["Robots"]);
      expect(await titles(ai.id)).toEqual(["Robots"]);
      expect((await listPublicPosts({ categoryId: tech.id })).map((p) => p.title)).toEqual(["Robots"]);
      expect(await listPublicPosts({ categoryId: tech.id, includeSubcategories: false })).toEqual([]);
      expect((await getCategoriesByIds([ai.id])).get(ai.id)?.postCount).toBe(1);
      expect((await getTagsByIds([tag.id])).get(tag.id)?.postCount).toBe(1);

      await withTransaction(async (session) => {
        const { moved, remaining } = await reassignCategoryPosts(ai.id, life.id, session);
        expect([moved, remaining]).toEqual([1, 0]);
      });
      expect(await titles(life.id)).toHaveLength(2);
      expect((await Posts().findById(inAi.id).lean())?.live?.categoryId?.toString()).toBe(life.id);
      expect((await getCategoriesByIds([life.id])).get(life.id)?.postCount).toBe(2);

      await withTransaction((session) => removeTagFromPosts(tag.id, session));
      const post = await Posts().findById(inAi.id).lean();
      expect([post?.tagIds.length, post?.live?.tagIds.length]).toEqual([0, 0]);
      expect(await Categories().countDocuments()).toBe(3);
    });
  });
});
