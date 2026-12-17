import { z } from "zod";

export const REACTION_TYPES = ["like", "bookmark"] as const;
export type ReactionType = (typeof REACTION_TYPES)[number];

const objectId = z.string().regex(/^[a-f0-9]{24}$/, "Invalid id.");
export const setReactionSchema = z.object({ postId: objectId, type: z.enum(REACTION_TYPES), on: z.boolean() });
export const reactionStateSchema = z.object({ postId: objectId });

export interface ReactionState {
  likes: number;
  liked: boolean;
  bookmarked: boolean;
}
