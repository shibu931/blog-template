import { beforeEach, describe, expect, it, vi } from "vitest";
import { Comments, createComment } from "@/modules/comments";
import {
  analyzePost,
  createReport,
  listQueue,
  listSuspiciousAccounts,
  ModerationActions,
  ModerationReports,
  markCommentSpam,
  resolveItem,
  SpamDetections,
  ContentFingerprints,
} from "@/modules/moderation";
import { ensureAuthorForUser } from "@/modules/authors";
import { AuditLogs } from "@/modules/audit";
import { listNotifications } from "@/modules/notifications";
import { applyTransition, createPost, deletePost, updatePost } from "@/modules/posts";
import type { Actor } from "@/modules/rbac";
import { invalidateSettingsCache, updateSettings } from "@/modules/settings";
import { resetDatabases } from "../support/db";
import { makeActor, setupRbac } from "../support/factories";
import { COMMUTING, SOURDOUGH_A, SOURDOUGH_A_LIGHTLY_EDITED, SOURDOUGH_B, SPAM_BODY } from "../support/articles";

// Each test seeds posts and runs a full analysis; give them room when the whole suite runs in parallel.
vi.setConfig({ testTimeout: 90_000 });

async function writer(role: string): Promise<Actor> {
  const { user, actor } = await makeActor(role);
  const author = await ensureAuthorForUser(user.id);
  return { ...actor, authorId: author.id };
}

describe("moderation: duplicates", () => {
  let admin: Actor;
  let author: Actor;
  let moderator: Actor;

  beforeEach(async () => {
    await resetDatabases();
    await setupRbac();
    invalidateSettingsCache();
    admin = await writer("admin");
    author = await writer("author");
    moderator = (await makeActor("moderator")).actor;
  });

  const publish = async (title: string, body: string) => {
    const { id } = await createPost(admin, { title, body });
    await applyTransition(admin, { id, action: "publish" });
    await analyzePost(id);
    return id;
  };

  it("detects a resubmitted article, in any form (spec test 5)", async () => {
    const originalId = await publish("Sourdough basics", SOURDOUGH_A);
    expect((await listQueue(moderator, { queue: "duplicates" })).items).toHaveLength(0);

    // 1. identical text under a new title
    const exact = await createPost(author, { title: "My bread story", body: SOURDOUGH_A });
    const a = await analyzePost(exact.id);
    expect(a?.signals.map((s) => s.code)).toContain("dup.exact");
    expect(a?.band).toBe("high");

    // 2. same text with different case and punctuation
    const reformatted = await createPost(author, {
      title: "Another bread story",
      body: SOURDOUGH_A.toUpperCase().replace(/,/g, ";"),
    });
    expect((await analyzePost(reformatted.id))?.signals.map((s) => s.code)).toContain("dup.normalized");

    // 3. lightly reworded copy
    const reworded = await createPost(author, { title: "Sourdough, my way", body: SOURDOUGH_A_LIGHTLY_EDITED });
    const near = await analyzePost(reworded.id);
    expect(near?.signals.map((s) => s.code)).toContain("dup.nearMinHash");
    expect(near?.matches.some((m) => m.subjectId === originalId)).toBe(true);

    const queue = await listQueue(moderator, { queue: "duplicates" });
    expect(queue.items).toHaveLength(3);
    const item = queue.items.find((i) => i.subject?.id === exact.id)!;
    // Moderators see which content it matches, and why.
    expect(item.matches.map((m) => m.id)).toContain(originalId);
    expect(item.signals.some((s) => s.explanation.includes("identical"))).toBe(true);
    expect(item.priority).toBe("high");
  });

  it("does not flag different articles on the same topic", async () => {
    await publish("Sourdough basics", SOURDOUGH_A);
    const other = await createPost(author, { title: "Wild yeast for beginners", body: SOURDOUGH_B });
    const result = await analyzePost(other.id);
    expect(result?.band).toBe("low");
    expect(result?.matches).toHaveLength(0);
    const third = await createPost(author, { title: "Cycling to work", body: COMMUTING });
    expect((await analyzePost(third.id))?.band).toBe("low");
    expect((await listQueue(moderator, { queue: "duplicates" })).items).toHaveLength(0);
    expect((await listQueue(moderator, { queue: "spam" })).items).toHaveLength(0);
  });

  it("tells the author a similar article exists without revealing which", async () => {
    const originalId = await publish("Sourdough basics", SOURDOUGH_A);
    const copy = await createPost(author, { title: "My bread story", body: SOURDOUGH_A });
    await analyzePost(copy.id);
    const notes = await listNotifications(author, { unreadOnly: false });
    const similar = notes.items.find((n) => n.type === "post.similar");
    expect(similar).toBeTruthy();
    expect(JSON.stringify(similar)).not.toContain(originalId);
    expect(JSON.stringify(similar)).not.toContain("Sourdough basics");
    // Authors have no access to the queue that does show the match.
    await expect(listQueue(author, { queue: "duplicates" })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("matches against drafts too, but not against posts in the trash", async () => {
    const draft = await createPost(admin, { title: "Draft bread", body: SOURDOUGH_A });
    await analyzePost(draft.id);
    const copy = await createPost(author, { title: "Copied bread", body: SOURDOUGH_A });
    expect((await analyzePost(copy.id))?.signals.map((s) => s.code)).toContain("dup.exact");
    await deletePost(admin, draft.id);
    expect((await analyzePost(copy.id))?.signals.map((s) => s.code)).not.toContain("dup.exact");
    // The item cleared itself with the re-analysis.
    expect((await listQueue(moderator, { queue: "duplicates" })).items).toHaveLength(0);
  });

  it("is idempotent, and clears the item when the content is rewritten", async () => {
    await publish("Sourdough basics", SOURDOUGH_A);
    const copy = await createPost(author, { title: "My bread story", body: SOURDOUGH_A });
    await analyzePost(copy.id);
    await analyzePost(copy.id);
    expect(await SpamDetections().countDocuments({ subjectId: copy.id })).toBe(1);
    expect(await ModerationReports().countDocuments({ subjectId: copy.id, status: "open" })).toBe(1);
    expect(await ContentFingerprints().countDocuments({ postId: copy.id })).toBe(1);

    await updatePost(author, { id: copy.id, baseVersion: copy.version, title: "Cycling to work", body: COMMUTING });
    await analyzePost(copy.id);
    expect(await ModerationReports().countDocuments({ subjectId: copy.id, status: "open" })).toBe(0);
    expect((await listQueue(moderator, { queue: "duplicates", status: "closed" })).items).toHaveLength(1);
  });

  it("never changes the post's status, so unapproved content stays out of the public site (spec test 3)", async () => {
    await publish("Sourdough basics", SOURDOUGH_A);
    const copy = await createPost(author, { title: "My bread story", body: SOURDOUGH_A });
    await applyTransition(author, { id: copy.id, action: "submit" });
    await analyzePost(copy.id);
    const { Posts } = await import("@/modules/posts");
    const doc = await Posts().findById(copy.id).lean<{ status: string; live: unknown }>();
    expect(doc?.status).toBe("pending_review");
    expect(doc?.live).toBeFalsy();
  });

  it("analyses spam and thin content, honours the on/off switch", async () => {
    const spam = await createPost(author, { title: "Win big", body: SPAM_BODY });
    const r = await analyzePost(spam.id);
    expect(r?.band).toBe("high");
    expect((await listQueue(moderator, { queue: "spam" })).items).toHaveLength(1);

    await updateSettings(admin, "moderation", { enabled: false });
    invalidateSettingsCache();
    expect(await analyzePost(spam.id)).toBeNull();
  });
});

describe("moderation: decisions and reports", () => {
  let admin: Actor;
  let author: Actor;
  let moderator: Actor;
  let reader: Actor;
  let postId: string;

  beforeEach(async () => {
    await resetDatabases();
    await setupRbac();
    invalidateSettingsCache();
    admin = await writer("admin");
    author = await writer("author");
    moderator = (await makeActor("moderator")).actor;
    reader = (await makeActor("user")).actor;
    const created = await createPost(author, { title: "Cycling to work", body: COMMUTING });
    postId = created.id;
    await applyTransition(admin, { id: postId, action: "publish" });
  });

  it("lets readers report once, rejects self-reports and unreadable subjects", async () => {
    expect(await createReport(reader, { subjectType: "post", subjectId: postId, reason: "spam" })).toEqual({
      created: true,
    });
    expect(await createReport(reader, { subjectType: "post", subjectId: postId, reason: "abuse" })).toEqual({
      created: false,
    });
    expect(await ModerationReports().countDocuments({ subjectId: postId })).toBe(1);
    await expect(
      createReport(author, { subjectType: "post", subjectId: postId, reason: "spam" }),
    ).rejects.toMatchObject({
      code: "UNPROCESSABLE",
    });
    const draft = await createPost(author, { title: "Private draft", body: COMMUTING });
    await expect(
      createReport(reader, { subjectType: "post", subjectId: draft.id, reason: "spam" }),
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    // Guests (no permission) cannot report.
    await expect(
      createReport({ ...reader, permissions: new Set() } as unknown as Actor, {
        subjectType: "post",
        subjectId: postId,
        reason: "spam",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("raises priority when several readers report the same content", async () => {
    for (let i = 0; i < 3; i++) {
      const r = (await makeActor("user")).actor;
      await createReport(r, { subjectType: "post", subjectId: postId, reason: "spam", details: `note ${i}` });
    }
    const items = (await listQueue(moderator, { queue: "reports" })).items;
    expect(items).toHaveLength(3);
    expect(items.every((i) => i.priority === "high")).toBe(true);
    expect(items[0]?.subject?.title).toBe("Cycling to work");
  });

  it("records decisions immutably with an audit entry; only moderators may decide", async () => {
    await createReport(reader, { subjectType: "post", subjectId: postId, reason: "spam" });
    const [item] = (await listQueue(moderator, { queue: "reports" })).items;
    await expect(resolveItem(reader, { id: item!.id, decision: "dismiss" })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(listQueue(reader, { queue: "reports" })).rejects.toMatchObject({ code: "FORBIDDEN" });

    await resolveItem(moderator, { id: item!.id, decision: "false_positive", note: "Looks fine." });
    const action = await ModerationActions().findOne({ subjectId: postId }).lean<{ action: string; note: string }>();
    expect(action).toMatchObject({ action: "false_positive", note: "Looks fine." });
    expect(await AuditLogs().countDocuments({ action: "moderation.false_positive", targetId: postId })).toBe(1);
    expect((await listQueue(moderator, { queue: "reports" })).items).toHaveLength(0);
    // A second decision on the same item is refused.
    await expect(resolveItem(moderator, { id: item!.id, decision: "dismiss" })).rejects.toMatchObject({
      code: "CONFLICT",
    });
  });

  it("does not raise an item again after a false-positive decision until the content changes", async () => {
    const spam = await createPost(author, { title: "Win big", body: SPAM_BODY });
    await analyzePost(spam.id);
    const [item] = (await listQueue(moderator, { queue: "spam" })).items;
    await resolveItem(moderator, { id: item!.id, decision: "false_positive" });
    await analyzePost(spam.id);
    expect((await listQueue(moderator, { queue: "spam" })).items).toHaveLength(0);
    await updatePost(author, { id: spam.id, baseVersion: 0, title: "Win big now", body: `${SPAM_BODY} Act now!` });
    await analyzePost(spam.id);
    expect((await listQueue(moderator, { queue: "spam" })).items).toHaveLength(1);
  });

  it("only users who can configure rules may change the scoring", async () => {
    await expect(updateSettings(moderator, "moderation", { mediumThreshold: 10 })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(updateSettings(admin, "moderation", { mediumThreshold: 80, highThreshold: 60 })).rejects.toMatchObject(
      {
        code: "VALIDATION",
      },
    );
    await updateSettings(admin, "moderation", { mediumThreshold: 50, highThreshold: 90 });
  });

  it("holds high-risk comments with the reasons, publishes normal ones, and marks spam from the queue", async () => {
    // Make the reader trusted so only the spam score decides.
    const ok = await createComment(reader, { postId, parentId: null, body: "Great route, thanks for sharing." });
    expect(ok.status).toBe("pending"); // first comment is always held by the comment settings
    await Comments().updateOne({ _id: ok.id }, { $set: { status: "published" } });
    const fine = await createComment(reader, { postId, parentId: null, body: "I will try the canal path this week." });
    expect(fine.status).toBe("published");

    const spam = await createComment(reader, { postId, parentId: null, body: SPAM_BODY });
    expect(spam.status).toBe("pending");
    const held = await Comments().findById(spam.id).lean<{ holdReason: string }>();
    expect(held?.holdReason).toMatch(/Flagged for review/);

    const [item] = (await listQueue(moderator, { queue: "spam" })).items;
    expect(item?.subject?.type).toBe("comment");
    expect(item?.signals.length).toBeGreaterThan(0);

    await markCommentSpam(moderator, { id: item!.id, note: "Obvious spam" });
    expect((await Comments().findById(spam.id).lean<{ status: string }>())?.status).toBe("spam");
    expect((await listQueue(moderator, { queue: "spam" })).items).toHaveLength(0);
    expect(await ModerationActions().countDocuments({ action: "mark_spam" })).toBe(1);
  });

  it("lists accounts whose recent comments were mostly rejected", async () => {
    const bad = await makeActor("user");
    const fine = await makeActor("user");
    const mk = (userId: string, status: "rejected" | "spam" | "published") =>
      Comments().create({ postId, authorUserId: userId, body: `c ${Math.random()}`, status, depth: 0 });
    for (let i = 0; i < 3; i++) await mk(bad.user.id, i === 0 ? "rejected" : "spam");
    await mk(bad.user.id, "published");
    await mk(fine.user.id, "rejected");
    await mk(fine.user.id, "published");
    const accounts = await listSuspiciousAccounts(moderator);
    expect(accounts.map((a) => a.userId)).toEqual([bad.user.id]);
    expect(accounts[0]).toMatchObject({ rejected: 3, total: 4 });
    expect(JSON.stringify(accounts)).not.toContain("@"); // no email addresses in the queue
    await expect(listSuspiciousAccounts(reader)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
