import { beforeEach, describe, expect, it } from "vitest";
import { AuditLogs } from "@/modules/audit";
import { ensureAuthorForUser } from "@/modules/authors";
import {
  createComment,
  deleteOwnComment,
  editComment,
  listCommentsForModeration,
  listOwnComments,
  listPublicComments,
  moderateComment,
} from "@/modules/comments";
import { Notifications } from "@/modules/notifications";
import { applyTransition, createPost } from "@/modules/posts";
import { getReactionState, listBookmarks, setReaction } from "@/modules/reactions";
import type { Actor } from "@/modules/rbac";
import { invalidateSettingsCache, updateSettings } from "@/modules/settings";
import { resetDatabases } from "../support/db";
import { makeActor, setupRbac } from "../support/factories";

const forbidden = { code: "FORBIDDEN" };

async function writer(role: string): Promise<Actor> {
  const { user, actor } = await makeActor(role);
  const author = await ensureAuthorForUser(user.id);
  return { ...actor, authorId: author.id };
}

async function publishedPost(owner: Actor, title = "Public post"): Promise<string> {
  const { id } = await createPost(owner, { title, body: "Body text here." });
  await applyTransition(owner, { id, action: "publish" });
  return id;
}

async function draftPost(owner: Actor): Promise<string> {
  return (await createPost(owner, { title: "Hidden draft", body: "Not public." })).id;
}

describe("reactions", () => {
  let admin: Actor;
  let postId: string;
  beforeEach(async () => {
    await resetDatabases();
    await setupRbac();
    admin = await writer("admin");
    postId = await publishedPost(admin);
  });

  it("likes and bookmarks idempotently and keeps counts exact", async () => {
    const reader = (await makeActor("user")).actor;
    const other = (await makeActor("user")).actor;
    await setReaction(reader, { postId, type: "like", on: true });
    await setReaction(reader, { postId, type: "like", on: true });
    await setReaction(other, { postId, type: "like", on: true });
    await setReaction(reader, { postId, type: "bookmark", on: true });
    expect(await getReactionState(reader, { postId })).toEqual({ likes: 2, liked: true, bookmarked: true });
    expect(await getReactionState(null, { postId })).toEqual({ likes: 2, liked: false, bookmarked: false });
    await setReaction(reader, { postId, type: "like", on: false });
    await setReaction(reader, { postId, type: "like", on: false });
    expect((await getReactionState(reader, { postId })).likes).toBe(1);
  });

  it("only acts on public posts and for signed-in users with the permission", async () => {
    const reader = (await makeActor("user")).actor;
    const draft = await draftPost(admin);
    await expect(setReaction(reader, { postId: draft, type: "like", on: true })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    const noPerm: Actor = { ...reader, permissions: new Set() };
    await expect(setReaction(noPerm, { postId, type: "like", on: true })).rejects.toMatchObject(forbidden);
  });

  it("lists only the viewer's own bookmarks that are still public", async () => {
    const reader = (await makeActor("user")).actor;
    const other = (await makeActor("user")).actor;
    await setReaction(reader, { postId, type: "bookmark", on: true });
    expect((await listBookmarks(reader)).map((p) => p.id)).toEqual([postId]);
    expect(await listBookmarks(other)).toEqual([]);
  });
});

describe("comments", () => {
  let admin: Actor;
  let postId: string;
  beforeEach(async () => {
    await resetDatabases();
    await setupRbac();
    invalidateSettingsCache();
    admin = await writer("admin");
    postId = await publishedPost(admin);
  });

  it("holds a first comment, then publishes later ones", async () => {
    const reader = (await makeActor("user")).actor;
    const first = await createComment(reader, { postId, body: "Hello there" });
    expect(first.status).toBe("pending");
    expect((await listPublicComments(null, { postId })).filter((c) => !c.removed)).toHaveLength(0);
    // The author of a held comment sees it, marked as waiting.
    const own = await listPublicComments(reader, { postId });
    expect(own).toMatchObject([{ body: "Hello there", pending: true, mine: true }]);

    await moderateComment(admin, { id: first.id, status: "published" });
    const second = await createComment(reader, { postId, body: "Another thought" });
    expect(second.status).toBe("published");
    expect((await listPublicComments(null, { postId })).map((c) => c.body)).toEqual(["Hello there", "Another thought"]);
  });

  it("never shows unapproved, rejected or spam comments to the public", async () => {
    const reader = (await makeActor("user")).actor;
    const { id } = await createComment(reader, { postId, body: "spammy words" });
    for (const status of ["rejected", "spam"] as const) {
      await moderateComment(admin, { id, status });
      expect(await listPublicComments(null, { postId })).toEqual([]);
    }
  });

  it("only works on public posts and honours the off switch", async () => {
    const reader = (await makeActor("user")).actor;
    await expect(createComment(reader, { postId: await draftPost(admin), body: "x" })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await updateSettings(admin, "comments", { enabled: false, moderation: "first", maxLinks: 2 });
    await expect(createComment(reader, { postId, body: "x" })).rejects.toMatchObject({ code: "UNPROCESSABLE" });
  });

  it("treats a repeated submission as one comment", async () => {
    const reader = (await makeActor("user")).actor;
    const a = await createComment(reader, { postId, body: "Same words" });
    const b = await createComment(reader, { postId, body: "Same words" });
    expect(b.id).toBe(a.id);
    expect(await listOwnComments(reader)).toHaveLength(1);
  });

  it("holds comments with too many links and trusts moderators and the post's own author", async () => {
    await updateSettings(admin, "comments", { enabled: true, moderation: "none", maxLinks: 1 });
    const reader = (await makeActor("user")).actor;
    const spammy = await createComment(reader, { postId, body: "see https://a.example and https://b.example" });
    expect(spammy.status).toBe("pending");
    expect((await createComment(reader, { postId, body: "plain words" })).status).toBe("published");
    expect((await createComment(admin, { postId, body: "https://a.example https://b.example" })).status).toBe(
      "published",
    );
  });

  it("builds replies up to three levels and refuses deeper or foreign parents", async () => {
    await updateSettings(admin, "comments", { enabled: true, moderation: "none", maxLinks: 2 });
    const reader = (await makeActor("user")).actor;
    const c0 = await createComment(reader, { postId, body: "level 0" });
    const c1 = await createComment(reader, { postId, parentId: c0.id, body: "level 1" });
    const c2 = await createComment(reader, { postId, parentId: c1.id, body: "level 2" });
    await expect(createComment(reader, { postId, parentId: c2.id, body: "level 3" })).rejects.toMatchObject({
      code: "UNPROCESSABLE",
    });
    const otherPost = await publishedPost(admin, "Another");
    await expect(
      createComment(reader, { postId: otherPost, parentId: c0.id, body: "wrong post" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect((await listPublicComments(null, { postId })).map((c) => c.depth)).toEqual([0, 1, 2]);
  });

  it("keeps a placeholder for a deleted comment that has replies", async () => {
    await updateSettings(admin, "comments", { enabled: true, moderation: "none", maxLinks: 2 });
    const a = (await makeActor("user")).actor;
    const b = (await makeActor("user")).actor;
    const parent = await createComment(a, { postId, body: "original" });
    await createComment(b, { postId, parentId: parent.id, body: "reply" });
    await deleteOwnComment(a, parent.id);
    expect(await listPublicComments(null, { postId })).toMatchObject([
      { body: "", removed: true },
      { body: "reply", removed: false },
    ]);
    await expect(deleteOwnComment(b, parent.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("lets only the author edit, within the window, and re-checks the edit", async () => {
    await updateSettings(admin, "comments", { enabled: true, moderation: "none", maxLinks: 0 });
    const a = (await makeActor("user")).actor;
    const b = (await makeActor("user")).actor;
    const c = await createComment(a, { postId, body: "fine" });
    await expect(editComment(b, { id: c.id, body: "hijack" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect((await editComment(a, { id: c.id, body: "now with https://spam.example" })).status).toBe("pending");
  });

  it("restricts moderation to moderators, audits it and tells the commenter", async () => {
    const reader = (await makeActor("user")).actor;
    const outsider = (await makeActor("author")).actor;
    const { id } = await createComment(reader, { postId, body: "please approve" });
    await expect(moderateComment(reader, { id, status: "published" })).rejects.toMatchObject(forbidden);
    await expect(moderateComment(outsider, { id, status: "published" })).rejects.toMatchObject(forbidden);
    await expect(listCommentsForModeration(reader, {})).rejects.toMatchObject(forbidden);

    const moderator = (await makeActor("moderator")).actor;
    await moderateComment(moderator, { id, status: "published" });
    expect(await AuditLogs().countDocuments({ action: "comment.published", targetId: id })).toBe(1);
    expect(await Notifications().countDocuments({ userId: reader.userId, type: "comment.approved" })).toBe(1);
    const queue = await listCommentsForModeration(moderator, { status: "published" });
    expect(queue.items.map((i) => i.id)).toEqual([id]);
    expect(queue.counts.pending).toBe(0);
  });

  it("notifies the post owner of published comments, but not about their own", async () => {
    await updateSettings(admin, "comments", { enabled: true, moderation: "none", maxLinks: 2 });
    const reader = (await makeActor("user")).actor;
    await createComment(reader, { postId, body: "nice post" });
    await createComment(admin, { postId, body: "thanks" });
    expect(await Notifications().countDocuments({ userId: admin.userId, type: "comment.new" })).toBe(1);
  });
});
