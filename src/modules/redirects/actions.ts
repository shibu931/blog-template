"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { defineAction } from "@/server/actions/define-action";
import { deleteRedirect, listRedirects, redirectInputSchema, saveRedirect } from "./manager";

export const listRedirectsAction = defineAction({
  name: "redirects.list",
  access: { permissions: ["redirect.manage"] },
  input: z.object({ q: z.string().max(100).optional(), page: z.number().int().min(1).max(10_000).optional() }),
  rateLimit: { limit: 600, windowMs: 60 * 60_000 },
  handler: async ({ input, auth }) => listRedirects(auth.actor, input),
});

export const saveRedirectAction = defineAction({
  name: "redirects.save",
  access: { permissions: ["redirect.manage"] },
  input: redirectInputSchema.extend({
    id: z
      .string()
      .regex(/^[a-f0-9]{24}$/)
      .optional(),
  }),
  rateLimit: { limit: 200, windowMs: 60 * 60_000 },
  handler: async ({ input, auth }) => {
    const { id, ...rest } = input;
    const saved = await saveRedirect(auth.actor, rest, id);
    revalidatePath("/admin/redirects");
    return saved;
  },
});

export const deleteRedirectAction = defineAction({
  name: "redirects.delete",
  access: { permissions: ["redirect.manage"] },
  input: z.object({ id: z.string().regex(/^[a-f0-9]{24}$/) }),
  rateLimit: { limit: 200, windowMs: 60 * 60_000 },
  handler: async ({ input, auth }) => {
    await deleteRedirect(auth.actor, input.id);
    revalidatePath("/admin/redirects");
    return { id: input.id };
  },
});
