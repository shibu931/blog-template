"use server";

import { revalidatePath, updateTag } from "next/cache";
import { defineAction } from "@/server/actions/define-action";
import { followSchema } from "./schemas";
import { followAuthor, unfollowAuthor } from "./service";

export const followAuthorAction = defineAction({
  name: "follows.follow",
  access: { authenticated: true },
  input: followSchema,
  rateLimit: { limit: 60, windowMs: 60 * 60_000 },
  handler: async ({ input, auth }) => {
    const res = await followAuthor(auth.actor, input);
    revalidatePath("/account/following");
    updateTag("authors");
    return res;
  },
});

export const unfollowAuthorAction = defineAction({
  name: "follows.unfollow",
  access: { authenticated: true },
  input: followSchema,
  rateLimit: { limit: 60, windowMs: 60 * 60_000 },
  handler: async ({ input, auth }) => {
    const res = await unfollowAuthor(auth.actor, input);
    revalidatePath("/account/following");
    updateTag("authors");
    return res;
  },
});
