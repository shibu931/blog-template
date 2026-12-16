import { beforeEach, describe, expect, it } from "vitest";
import { AuditLogs } from "@/modules/audit";
import {
  Authors,
  ensureAuthorForUser,
  getAuthorForAdmin,
  getOwnAuthorProfile,
  listAuthorsForAdmin,
  setAuthorVerified,
  updateAuthorAsAdmin,
  updateOwnAuthorProfile,
} from "@/modules/authors";
import { followAuthor, isFollowing, listFollowing, unfollowAuthor } from "@/modules/follows";
import { Notifications } from "@/modules/notifications";
import { createPost, getAuthorPostStats } from "@/modules/posts";
import type { Actor } from "@/modules/rbac";
import { resetDatabases } from "../support/db";
import { makeActor, setupRbac } from "../support/factories";

const forbidden = { code: "FORBIDDEN" };
const notFound = { code: "NOT_FOUND" };

async function writer(role = "author"): Promise<{ actor: Actor; authorId: string }> {
  const { user, actor } = await makeActor(role);
  const author = await ensureAuthorForUser(user.id);
  return { actor: { ...actor, authorId: author.id }, authorId: author.id };
}

const profile = (over: Record<string, unknown> = {}) => ({
  displayName: "Ada Writer",
  slug: "ada-writer",
  bio: "I write.",
  expertise: ["Rust", "rust", "Databases"],
  socials: { website: "https://example.com", twitter: "", github: "", linkedin: "", mastodon: "" },
  ...over,
});

describe("author profiles", () => {
  beforeEach(async () => {
    await resetDatabases();
    await setupRbac();
  });

  it("lets an author edit their own profile, de-duplicating topics, and audits it", async () => {
    const { actor, authorId } = await writer();
    const saved = await updateOwnAuthorProfile(actor, profile());
    expect(saved).toMatchObject({
      id: authorId,
      displayName: "Ada Writer",
      slug: "ada-writer",
      expertise: ["Rust", "Databases"],
    });
    expect(await AuditLogs().countDocuments({ action: "author.profile_updated" })).toBe(1);
    expect((await getOwnAuthorProfile(actor))?.bio).toBe("I write.");
  });

  it("creates the profile on first use for roles that can write, not for plain users", async () => {
    const { actor } = await makeActor("author");
    expect(await getOwnAuthorProfile(actor)).not.toBeNull();
    const { actor: reader } = await makeActor("user");
    expect(await getOwnAuthorProfile(reader)).toBeNull();
    await expect(updateOwnAuthorProfile(reader, profile())).rejects.toMatchObject(forbidden);
  });

  it("rejects unsafe links and a slug another author uses", async () => {
    const a = await writer();
    const b = await writer();
    await updateOwnAuthorProfile(a.actor, profile());
    await expect(updateOwnAuthorProfile(b.actor, profile())).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(
      updateOwnAuthorProfile(b.actor, profile({ slug: "bee", socials: { website: "javascript:alert(1)" } })),
    ).rejects.toThrow();
  });

  it("keeps an author away from other authors' profiles and from verification", async () => {
    const a = await writer();
    const b = await writer();
    await expect(updateAuthorAsAdmin(a.actor, { ...profile(), id: b.authorId })).rejects.toMatchObject(forbidden);
    await expect(getAuthorForAdmin(a.actor, b.authorId)).rejects.toMatchObject(forbidden);
    await expect(listAuthorsForAdmin(a.actor, { sort: "joinedAt", dir: "desc" })).rejects.toMatchObject(forbidden);
    await expect(setAuthorVerified(a.actor, { id: a.authorId, verified: true })).rejects.toMatchObject(forbidden);
    expect((await Authors().findById(a.authorId))?.verified).toBe(false);
  });

  it("lets an admin edit and verify; verification is idempotent and notifies once", async () => {
    const a = await writer();
    const admin = await writer("admin");
    const edited = await updateAuthorAsAdmin(admin.actor, { ...profile({ displayName: "Edited" }), id: a.authorId });
    expect(edited.displayName).toBe("Edited");

    await setAuthorVerified(admin.actor, { id: a.authorId, verified: true });
    await setAuthorVerified(admin.actor, { id: a.authorId, verified: true });
    const doc = await Authors().findById(a.authorId);
    expect(doc?.verified).toBe(true);
    expect(await AuditLogs().countDocuments({ action: "author.verified" })).toBe(1);
    expect(await Notifications().countDocuments({ type: "author.verified" })).toBe(1);

    await setAuthorVerified(admin.actor, { id: a.authorId, verified: false });
    expect((await Authors().findById(a.authorId))?.verifiedAt).toBeNull();
  });

  it("lists and filters authors for admins", async () => {
    const admin = await writer("admin");
    const a = await writer();
    await writer();
    await setAuthorVerified(admin.actor, { id: a.authorId, verified: true });
    const all = await listAuthorsForAdmin(admin.actor, { sort: "joinedAt", dir: "desc" });
    expect(all.items).toHaveLength(3);
    const verified = await listAuthorsForAdmin(admin.actor, { sort: "joinedAt", dir: "desc", verified: true });
    expect(verified.items.map((i) => i.id)).toEqual([a.authorId]);
    const found = await listAuthorsForAdmin(admin.actor, { sort: "displayName", dir: "asc", q: "zzz-none" });
    expect(found.items).toHaveLength(0);
  });
});

describe("following", () => {
  beforeEach(async () => {
    await resetDatabases();
    await setupRbac();
  });

  it("follows idempotently and keeps the follower count exact", async () => {
    const author = await writer();
    const { actor: fan } = await makeActor("user");
    await followAuthor(fan, { authorId: author.authorId });
    await followAuthor(fan, { authorId: author.authorId });
    expect((await Authors().findById(author.authorId))?.followerCount).toBe(1);
    expect(await isFollowing(fan, author.authorId)).toBe(true);

    await unfollowAuthor(fan, { authorId: author.authorId });
    await unfollowAuthor(fan, { authorId: author.authorId });
    expect((await Authors().findById(author.authorId))?.followerCount).toBe(0);
    expect(await isFollowing(fan, author.authorId)).toBe(false);
  });

  it("counts concurrent follows from different users and the same user correctly", async () => {
    const author = await writer();
    const fans = await Promise.all([makeActor("user"), makeActor("user"), makeActor("user")]);
    await Promise.all([
      ...fans.map((f) => followAuthor(f.actor, { authorId: author.authorId })),
      followAuthor(fans[0]!.actor, { authorId: author.authorId }).catch(() => null),
    ]);
    expect((await Authors().findById(author.authorId))?.followerCount).toBe(3);
  });

  it("refuses to follow yourself or an unknown author, and lists only your own follows", async () => {
    const author = await writer();
    await expect(followAuthor(author.actor, { authorId: author.authorId })).rejects.toMatchObject({
      code: "UNPROCESSABLE",
    });
    const { actor: fan } = await makeActor("user");
    await expect(followAuthor(fan, { authorId: "a".repeat(24) })).rejects.toMatchObject(notFound);
    await followAuthor(fan, { authorId: author.authorId });
    const { actor: other } = await makeActor("user");
    expect((await listFollowing(fan)).map((f) => f.authorId)).toEqual([author.authorId]);
    expect(await listFollowing(other)).toEqual([]);
  });
});

describe("author post stats", () => {
  beforeEach(async () => {
    await resetDatabases();
    await setupRbac();
  });

  it("shows real figures to the author and to reviewers, and hides them from other authors", async () => {
    const a = await writer();
    const b = await writer();
    const moderator = await writer("moderator");
    await createPost(a.actor, { title: "One", body: "Some words in a post." });
    await createPost(a.actor, { title: "Two", body: "More." });

    const own = await getAuthorPostStats(a.actor, a.authorId);
    expect(own).toMatchObject({ total: 2, words: 6, trashed: 0 });
    expect(own.byStatus.draft).toBe(2);
    expect(own.recent).toHaveLength(2);

    expect((await getAuthorPostStats(moderator.actor, a.authorId)).total).toBe(2);
    await expect(getAuthorPostStats(b.actor, a.authorId)).rejects.toMatchObject(notFound);
  });
});
