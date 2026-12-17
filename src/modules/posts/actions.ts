"use server";

import { revalidatePath, updateTag } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { can } from "@/modules/rbac";
import { searchTags } from "@/modules/tags";
import { defineAction } from "@/server/actions/define-action";
import { errors } from "@/server/errors";
import { drainJobs, enqueueJob } from "@/server/jobs/queue";
import { logger } from "@/server/log/logger";
import { getPostForEditor, searchPostsForActor } from "./queries";
import {
  autosaveSchema,
  createPostSchema,
  editorialNoteSchema,
  restoreRevisionSchema,
  transitionSchema,
  updatePostSchema,
} from "./schemas";
import {
  addEditorialNote,
  applyTransition,
  clearAutosave,
  createPost,
  deletePost,
  restorePost,
  restoreRevision,
  saveAutosave,
  updatePost,
} from "./service";

/**
 * Post actions. `access` is the coarse gate; the service decides per post (ownership,
 * status, workflow) with the same rules the editor UI uses to show buttons.
 */

const idSchema = z.object({ id: z.string().regex(/^[a-f0-9]{24}$/, "Invalid id.") });
const EDIT_LIMIT = { limit: 120, windowMs: 60_000 };

/**
 * Ask for a content analysis (duplicates, spam and quality signals) and run it right after the
 * response, so the review queue is current without waiting for the daily cron. Best effort:
 * saving never fails because analysis could not be scheduled.
 */
async function queueAnalysis(id: string): Promise<void> {
  try {
    await enqueueJob("moderation.analyzePost", { postId: id }, { dedupeKey: `moderation.analyzePost:${id}` });
    after(async () => {
      await drainJobs({ budgetMs: 20_000, maxJobs: 5 });
    });
  } catch (err) {
    logger.warn({ err, postId: id }, "could not schedule content analysis");
  }
}

function revalidatePost(id: string) {
  revalidatePath("/admin/posts");
  revalidatePath(`/admin/posts/${id}`);
}

export const createPostAction = defineAction({
  name: "posts.create",
  access: { permissions: ["post.create"] },
  input: createPostSchema,
  rateLimit: { limit: 30, windowMs: 60 * 60_000 },
  handler: async ({ input, auth }) => {
    const created = await createPost(auth.actor, input);
    await queueAnalysis(created.id);
    revalidatePath("/admin/posts");
    return created;
  },
});

export const updatePostAction = defineAction({
  name: "posts.update",
  access: { authenticated: true },
  input: updatePostSchema,
  rateLimit: EDIT_LIMIT,
  handler: async ({ input, auth }) => {
    const result = await updatePost(auth.actor, input);
    await clearAutosave(auth.actor, input.id);
    await queueAnalysis(input.id);
    revalidatePost(input.id);
    return result;
  },
});

/** Debounced by the editor. Stores recovery state only; it never changes the post or its revisions. */
export const autosavePostAction = defineAction({
  name: "posts.autosave",
  access: { authenticated: true },
  input: autosaveSchema,
  rateLimit: { limit: 240, windowMs: 60_000 },
  handler: async ({ input, auth }) => saveAutosave(auth.actor, input),
});

export const discardAutosaveAction = defineAction({
  name: "posts.discardAutosave",
  access: { authenticated: true },
  input: idSchema,
  handler: async ({ input, auth }) => {
    await clearAutosave(auth.actor, input.id);
    return { ok: true as const };
  },
});

/** The current saved state, for resolving an edit conflict (reload or compare). */
export const getLatestPostAction = defineAction({
  name: "posts.getLatest",
  access: { authenticated: true },
  input: idSchema,
  handler: async ({ input, auth }) => {
    const post = await getPostForEditor(auth.actor, input.id);
    return {
      version: post.version,
      title: post.title,
      subtitle: post.subtitle,
      excerpt: post.excerpt,
      doc: post.doc,
      body: post.body,
    };
  },
});

export const transitionPostAction = defineAction({
  name: "posts.transition",
  access: { authenticated: true },
  input: transitionSchema,
  rateLimit: { limit: 60, windowMs: 60_000 },
  handler: async ({ input, auth }) => {
    const result = await applyTransition(auth.actor, input);
    if (input.action !== "withdraw" && input.action !== "archive") await queueAnalysis(input.id);
    revalidatePost(input.id);
    revalidatePath("/content/[slug]", "page");
    updateTag("posts");
    return result;
  },
});

export const addEditorialNoteAction = defineAction({
  name: "posts.addNote",
  access: { authenticated: true },
  input: editorialNoteSchema,
  rateLimit: { limit: 30, windowMs: 60_000 },
  handler: async ({ input, auth }) => {
    await addEditorialNote(auth.actor, input);
    revalidatePath(`/admin/posts/${input.id}`);
    return null;
  },
});

export const deletePostAction = defineAction({
  name: "posts.delete",
  access: { authenticated: true },
  input: idSchema,
  rateLimit: { limit: 60, windowMs: 60_000 },
  handler: async ({ input, auth }) => {
    await deletePost(auth.actor, input.id);
    revalidatePost(input.id);
    revalidatePath("/content/[slug]", "page");
    updateTag("posts");
    return null;
  },
});

export const restorePostAction = defineAction({
  name: "posts.restore",
  access: { permissions: ["post.delete.any"] },
  input: idSchema,
  handler: async ({ input, auth }) => {
    await restorePost(auth.actor, input.id);
    revalidatePost(input.id);
    return null;
  },
});

export const restoreRevisionAction = defineAction({
  name: "posts.restoreRevision",
  access: { permissions: ["post.revision.restore"] },
  input: restoreRevisionSchema,
  rateLimit: { limit: 30, windowMs: 60_000 },
  handler: async ({ input, auth }) => {
    const result = await restoreRevision(auth.actor, input);
    await queueAnalysis(input.id);
    revalidatePost(input.id);
    revalidatePath(`/admin/posts/${input.id}/revisions`);
    return result;
  },
});

const searchSchema = z.object({ q: z.string().trim().max(100) });

/** Tag picker: names of existing tags, for anyone who writes or edits posts. */
export const searchTagsAction = defineAction({
  name: "posts.searchTags",
  access: { authenticated: true },
  input: searchSchema,
  rateLimit: { limit: 120, windowMs: 60_000 },
  handler: async ({ input, auth }) => {
    if (!can(auth.actor, "post.create") && !can(auth.actor, "post.update.any") && !can(auth.actor, "tag.manage")) {
      throw errors.forbidden();
    }
    return searchTags(input.q);
  },
});

/** Command palette: posts the actor can open. */
export const searchPostsAction = defineAction({
  name: "posts.search",
  access: { permissions: ["dashboard.access"] },
  input: searchSchema,
  rateLimit: { limit: 120, windowMs: 60_000 },
  handler: async ({ input, auth }) => searchPostsForActor(auth.actor, input.q),
});
