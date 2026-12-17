"use server";

import { revalidatePath } from "next/cache";
import { defineAction } from "@/server/actions/define-action";
import {
  createComment,
  deleteOwnComment,
  editComment,
  listCommentsForModeration,
  listPublicComments,
  moderateComment,
} from "./service";
import {
  commentIdSchema,
  createCommentSchema,
  editCommentSchema,
  listCommentsSchema,
  moderateCommentSchema,
  moderationQueueSchema,
} from "./shared";

export const createCommentAction = defineAction({
  name: "comments.create",
  access: { permissions: ["comment.create"] },
  input: createCommentSchema,
  rateLimit: { limit: 20, windowMs: 60 * 60_000 },
  handler: async ({ input, auth }) => {
    const result = await createComment(auth.actor, input);
    revalidatePath("/account/comments");
    return result;
  },
});

export const listCommentsAction = defineAction({
  name: "comments.list",
  access: { public: true },
  input: listCommentsSchema,
  rateLimit: { limit: 600, windowMs: 60 * 60_000 },
  handler: async ({ input, auth }) => listPublicComments(auth?.actor ?? null, input),
});

export const editCommentAction = defineAction({
  name: "comments.edit",
  access: { authenticated: true },
  input: editCommentSchema,
  rateLimit: { limit: 30, windowMs: 60 * 60_000 },
  handler: async ({ input, auth }) => editComment(auth.actor, input),
});

export const deleteOwnCommentAction = defineAction({
  name: "comments.deleteOwn",
  access: { authenticated: true },
  input: commentIdSchema,
  rateLimit: { limit: 60, windowMs: 60 * 60_000 },
  handler: async ({ input, auth }) => {
    await deleteOwnComment(auth.actor, input.id);
    revalidatePath("/account/comments");
    return null;
  },
});

export const moderateCommentAction = defineAction({
  name: "comments.moderate",
  access: { permissions: ["comment.moderate"] },
  input: moderateCommentSchema,
  rateLimit: { limit: 600, windowMs: 60 * 60_000 },
  handler: async ({ input, auth }) => {
    const result = await moderateComment(auth.actor, input);
    revalidatePath("/admin/comments");
    return result;
  },
});

export const listModerationAction = defineAction({
  name: "comments.listModeration",
  access: { permissions: ["comment.moderate"] },
  input: moderationQueueSchema,
  rateLimit: { limit: 300, windowMs: 60 * 60_000 },
  handler: async ({ input, auth }) => listCommentsForModeration(auth.actor, input),
});
