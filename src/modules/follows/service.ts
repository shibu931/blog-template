import "server-only";
import { Types } from "mongoose";
import { adjustFollowerCount, getActiveAuthor, Authors } from "@/modules/authors";
import type { Actor } from "@/modules/rbac";
import { withTransaction } from "@/server/db/transaction";
import { errors } from "@/server/errors";
import { Follows } from "./model";
import { followSchema, type FollowedAuthorDTO } from "./schemas";

/**
 * Follow / unfollow. Both are idempotent: following twice or unfollowing a non-follow
 * changes nothing and never skews `authors.followerCount` (the count moves only when a
 * follow row is actually inserted or removed, in the same transaction).
 */
export async function followAuthor(actor: Actor, input: unknown): Promise<{ following: true; followerCount: number }> {
  const { authorId } = followSchema.parse(input);
  return withTransaction(async (session) => {
    const author = await getActiveAuthor(authorId, session);
    if (!author) throw errors.notFound("Author not found.");
    if (author.userId === actor.userId) throw errors.unprocessable("You can't follow yourself.");
    const res = await Follows().updateOne(
      { userId: new Types.ObjectId(actor.userId), authorId: new Types.ObjectId(authorId) },
      { $setOnInsert: { userId: new Types.ObjectId(actor.userId), authorId: new Types.ObjectId(authorId) } },
      { upsert: true, session },
    );
    const inserted = res.upsertedCount > 0;
    if (inserted) await adjustFollowerCount(authorId, 1, session);
    return { following: true as const, followerCount: author.followerCount + (inserted ? 1 : 0) };
  });
}

export async function unfollowAuthor(actor: Actor, input: unknown): Promise<{ following: false }> {
  const { authorId } = followSchema.parse(input);
  await withTransaction(async (session) => {
    const res = await Follows().deleteOne(
      { userId: new Types.ObjectId(actor.userId), authorId: new Types.ObjectId(authorId) },
      { session },
    );
    if (res.deletedCount > 0) await adjustFollowerCount(authorId, -1, session);
  });
  return { following: false as const };
}

export async function isFollowing(actor: Actor, authorId: string): Promise<boolean> {
  if (!Types.ObjectId.isValid(authorId)) return false;
  return !!(await Follows().exists({ userId: actor.userId, authorId }));
}

/** The caller's own follows, newest first. Bounded: nobody follows thousands of authors. */
export async function listFollowing(actor: Actor, limit = 200): Promise<FollowedAuthorDTO[]> {
  const follows = await Follows()
    .find({ userId: actor.userId })
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit)
    .lean<{ authorId: Types.ObjectId; createdAt: Date }[]>();
  if (follows.length === 0) return [];
  const authors = await Authors()
    .find({ _id: { $in: follows.map((f) => f.authorId) } })
    .lean<{ _id: Types.ObjectId; slug: string; displayName: string; verified?: boolean }[]>();
  const byId = new Map(authors.map((a) => [a._id.toString(), a]));
  return follows.flatMap((f) => {
    const a = byId.get(f.authorId.toString());
    return a
      ? [
          {
            authorId: a._id.toString(),
            slug: a.slug,
            displayName: a.displayName,
            verified: !!a.verified,
            followedAt: f.createdAt.toISOString(),
          },
        ]
      : [];
  });
}
