"use server";

import { revalidatePath, updateTag } from "next/cache";
import { reassignCategoryPosts } from "@/modules/posts";
import { defineAction } from "@/server/actions/define-action";
import { withTransaction } from "@/server/db/transaction";
import {
  createCategorySchema,
  deleteCategorySchema,
  moveCategorySchema,
  reorderCategorySchema,
  updateCategorySchema,
} from "./schemas";
import { createCategory, deleteCategory, moveCategory, reorderCategory, updateCategory } from "./service";

const LIMIT = { limit: 120, windowMs: 60_000 };

function revalidate() {
  revalidatePath("/admin/categories");
  revalidatePath("/admin/posts");
  updateTag("taxonomy");
  updateTag("posts");
}

export const createCategoryAction = defineAction({
  name: "categories.create",
  access: { permissions: ["category.manage"] },
  input: createCategorySchema,
  rateLimit: LIMIT,
  handler: async ({ input, auth }) => {
    const node = await createCategory(auth.actor, input);
    revalidate();
    return { id: node.id };
  },
});

export const updateCategoryAction = defineAction({
  name: "categories.update",
  access: { permissions: ["category.manage"] },
  input: updateCategorySchema,
  rateLimit: LIMIT,
  handler: async ({ input, auth }) => {
    const node = await updateCategory(auth.actor, input);
    revalidate();
    return { id: node.id, path: node.path };
  },
});

export const moveCategoryAction = defineAction({
  name: "categories.move",
  access: { permissions: ["category.manage"] },
  input: moveCategorySchema,
  rateLimit: LIMIT,
  handler: async ({ input, auth }) => {
    const node = await moveCategory(auth.actor, input);
    revalidate();
    return { id: node.id, path: node.path };
  },
});

export const reorderCategoryAction = defineAction({
  name: "categories.reorder",
  access: { permissions: ["category.manage"] },
  input: reorderCategorySchema,
  rateLimit: LIMIT,
  handler: async ({ input, auth }) => {
    await reorderCategory(auth.actor, input);
    revalidate();
    return null;
  },
});

/**
 * Deletes a leaf category. Its posts (trashed ones included) move to `reassignTo`, or become
 * uncategorized when it is null; both steps commit together or not at all.
 */
export const deleteCategoryAction = defineAction({
  name: "categories.delete",
  access: { permissions: ["category.manage"] },
  input: deleteCategorySchema,
  rateLimit: LIMIT,
  handler: async ({ input, auth }) => {
    const moved = await withTransaction(async (session) => {
      const { moved, remaining } = await reassignCategoryPosts(input.id, input.reassignTo, session);
      await deleteCategory(auth.actor, input.id, remaining, session);
      return moved;
    });
    revalidate();
    return { moved };
  },
});
