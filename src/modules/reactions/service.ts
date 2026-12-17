import "server-only";
import { Types } from "mongoose";
import { recordServerEvent } from "@/modules/analytics";
import { getPublicPostRefs, listPublicPostsByIds, type PublicPostSummaryDTO } from "@/modules/posts";
import { can, type Actor } from "@/modules/rbac";
import { errors } from "@/server/errors";
import { Reactions } from "./model";
import { reactionStateSchema, setReactionSchema, type ReactionState } from "./shared";

/**
 * Likes and bookmarks on public posts. Setting is idempotent (`on: true` twice is one row),
 * so a double click, retry or two tabs cannot skew the count.
 */
export async function setReaction(actor: Actor, input: unknown): Promise<ReactionState> {
  const { postId, type, on } = setReactionSchema.parse(input);
  if (!can(actor, "reaction.create")) throw errors.forbidden();
  if (!(await getPublicPostRefs([postId])).has(postId)) throw errors.notFound("Post not found.");
  const key = {
    userId: new Types.ObjectId(actor.userId),
    targetType: "post" as const,
    targetId: new Types.ObjectId(postId),
    type,
  };
  if (on) {
    const res = await Reactions().updateOne(key, { $setOnInsert: key }, { upsert: true });
    if (res.upsertedCount > 0) await recordServerEvent(type, postId);
  } else await Reactions().deleteOne(key);
  return getReactionState(actor, { postId });
}

/** Public like count plus the viewer's own state (guests get `false`). */
export async function getReactionState(actor: Actor | null, input: unknown): Promise<ReactionState> {
  const { postId } = reactionStateSchema.parse(input);
  const target = new Types.ObjectId(postId);
  const [likes, mine] = await Promise.all([
    Reactions().countDocuments({ targetId: target, type: "like" }),
    actor
      ? Reactions()
          .find({ userId: actor.userId, targetType: "post", targetId: target })
          .lean<{ type: "like" | "bookmark" }[]>()
      : Promise.resolve([]),
  ]);
  return {
    likes,
    liked: mine.some((r) => r.type === "like"),
    bookmarked: mine.some((r) => r.type === "bookmark"),
  };
}

/** The viewer's bookmarked posts that are still public, newest bookmark first. */
export async function listBookmarks(actor: Actor, limit = 100): Promise<PublicPostSummaryDTO[]> {
  const rows = await Reactions()
    .find({ userId: actor.userId, type: "bookmark" })
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit)
    .lean<{ targetId: Types.ObjectId }[]>();
  return listPublicPostsByIds(rows.map((r) => r.targetId.toString()));
}
