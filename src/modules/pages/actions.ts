"use server";

import { revalidatePath, updateTag } from "next/cache";
import { z } from "zod";
import { addThemeMenuLink } from "@/modules/themes";
import { defineAction } from "@/server/actions/define-action";
import {
  addPageToMenuSchema,
  confirmReviewSchema,
  pageIdSchema,
  restorePageRevisionSchema,
  savePageSchema,
} from "./schemas";
import {
  confirmPageReviewed,
  createStarterPages,
  deletePage,
  getLivePageLink,
  publishPage,
  restorePageRevision,
  savePage,
  unpublishPage,
} from "./service";

const HOUR = 60 * 60_000;

/** Public pages are cached under the "pages" tag (site/data.ts). */
function refresh(id?: string) {
  updateTag("pages");
  revalidatePath("/admin/pages");
  if (id) revalidatePath(`/admin/pages/${id}`);
}

export const savePageAction = defineAction({
  name: "pages.save",
  access: { permissions: ["page.manage"] },
  input: savePageSchema,
  rateLimit: { limit: 600, windowMs: HOUR },
  handler: async ({ input, auth }) => {
    const saved = await savePage(auth.actor, input);
    revalidatePath("/admin/pages");
    return saved;
  },
});

export const publishPageAction = defineAction({
  name: "pages.publish",
  access: { permissions: ["page.publish"] },
  input: pageIdSchema,
  rateLimit: { limit: 200, windowMs: HOUR },
  handler: async ({ input, auth }) => {
    const res = await publishPage(auth.actor, input);
    refresh(input.id);
    return res;
  },
});

export const unpublishPageAction = defineAction({
  name: "pages.unpublish",
  access: { permissions: ["page.publish"] },
  input: pageIdSchema,
  rateLimit: { limit: 200, windowMs: HOUR },
  handler: async ({ input, auth }) => {
    const res = await unpublishPage(auth.actor, input);
    refresh(input.id);
    return res;
  },
});

export const deletePageAction = defineAction({
  name: "pages.delete",
  access: { permissions: ["page.manage"] },
  input: pageIdSchema,
  rateLimit: { limit: 100, windowMs: HOUR },
  handler: async ({ input, auth }) => {
    const res = await deletePage(auth.actor, input);
    refresh();
    return res;
  },
});

export const restorePageRevisionAction = defineAction({
  name: "pages.restore",
  access: { permissions: ["page.manage"] },
  input: restorePageRevisionSchema,
  rateLimit: { limit: 100, windowMs: HOUR },
  handler: async ({ input, auth }) => {
    const res = await restorePageRevision(auth.actor, input);
    revalidatePath(`/admin/pages/${input.id}`);
    return res;
  },
});

export const confirmPageReviewedAction = defineAction({
  name: "pages.confirmReviewed",
  access: { permissions: ["page.publish"] },
  input: confirmReviewSchema,
  rateLimit: { limit: 100, windowMs: HOUR },
  handler: async ({ input, auth }) => {
    await confirmPageReviewed(auth.actor, input);
    revalidatePath(`/admin/pages/${input.id}`);
    return { id: input.id };
  },
});

export const createStarterPagesAction = defineAction({
  name: "pages.starters",
  access: { permissions: ["page.manage"] },
  input: z.object({}).optional(),
  rateLimit: { limit: 20, windowMs: HOUR },
  handler: async ({ auth }) => {
    const res = await createStarterPages(auth.actor);
    revalidatePath("/admin/pages");
    return res;
  },
});

/** One click from the page editor: the page's link goes into the theme draft's menu or footer. */
export const addPageToMenuAction = defineAction({
  name: "pages.addToMenu",
  access: { permissions: ["page.manage", "theme.edit"] },
  input: addPageToMenuSchema,
  rateLimit: { limit: 100, windowMs: HOUR },
  handler: async ({ input, auth }) => {
    const link = await getLivePageLink(auth.actor, input.id);
    const res = await addThemeMenuLink(auth.actor, input.target, { label: link.title, href: link.href });
    revalidatePath("/admin/theme");
    return res;
  },
});
