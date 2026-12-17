"use server";

import { revalidatePath } from "next/cache";
import { defineAction } from "@/server/actions/define-action";
import { getReactionState, setReaction } from "./service";
import { reactionStateSchema, setReactionSchema } from "./shared";

export const setReactionAction = defineAction({
  name: "reactions.set",
  access: { permissions: ["reaction.create"] },
  input: setReactionSchema,
  rateLimit: { limit: 120, windowMs: 60 * 60_000 },
  handler: async ({ input, auth }) => {
    const state = await setReaction(auth.actor, input);
    if (input.type === "bookmark") revalidatePath("/account/bookmarks");
    return state;
  },
});

export const getReactionStateAction = defineAction({
  name: "reactions.state",
  access: { public: true },
  input: reactionStateSchema,
  rateLimit: { limit: 600, windowMs: 60 * 60_000 },
  handler: async ({ input, auth }) => getReactionState(auth?.actor ?? null, input),
});
