"use server";

import { revalidatePath, updateTag as expireTag } from "next/cache";
import { z } from "zod";
import { removeTagFromPosts } from "@/modules/posts";
import { defineAction } from "@/server/actions/define-action";
import { withTransaction } from "@/server/db/transaction";
import { tagFieldsSchema, updateTagSchema } from "./schemas";
import { createTag, deleteTag, updateTag } from "./service";

const LIMIT = { limit: 120, windowMs: 60_000 };

export const createTagAction = defineAction({
  name: "tags.create",
  access: { permissions: ["tag.manage"] },
  input: tagFieldsSchema,
  rateLimit: LIMIT,
  handler: async ({ input, auth }) => {
    const tag = await createTag(auth.actor, input);
    revalidatePath("/admin/tags");
    expireTag("taxonomy");
    expireTag("posts");
    return { id: tag.id, name: tag.name };
  },
});

export const updateTagAction = defineAction({
  name: "tags.update",
  access: { permissions: ["tag.manage"] },
  input: updateTagSchema,
  rateLimit: LIMIT,
  handler: async ({ input, auth }) => {
    const tag = await updateTag(auth.actor, input);
    revalidatePath("/admin/tags");
    expireTag("taxonomy");
    expireTag("posts");
    return { id: tag.id, name: tag.name };
  },
});

/** Deletes a tag and removes it from every post, in one transaction. */
export const deleteTagAction = defineAction({
  name: "tags.delete",
  access: { permissions: ["tag.manage"] },
  input: z.object({ id: z.string().regex(/^[a-f0-9]{24}$/, "Invalid id.") }),
  rateLimit: LIMIT,
  handler: async ({ input, auth }) => {
    const affected = await withTransaction(async (session) => {
      const n = await removeTagFromPosts(input.id, session);
      await deleteTag(auth.actor, input.id, session);
      return n;
    });
    revalidatePath("/admin/tags");
    expireTag("taxonomy");
    expireTag("posts");
    revalidatePath("/admin/posts");
    return { affected };
  },
});
