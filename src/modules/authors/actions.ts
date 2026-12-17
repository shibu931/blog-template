"use server";

import { revalidatePath, updateTag } from "next/cache";
import { defineAction } from "@/server/actions/define-action";
import { adminAuthorSchema, authorProfileSchema, verifyAuthorSchema } from "./schemas";
import { setAuthorVerified, updateAuthorAsAdmin, updateOwnAuthorProfile } from "./service";

/** Author actions. Services re-check ownership and permissions per author. */

export const updateOwnAuthorProfileAction = defineAction({
  name: "authors.updateOwn",
  access: { permissions: ["post.create"] },
  input: authorProfileSchema,
  rateLimit: { limit: 30, windowMs: 60 * 60_000 },
  handler: async ({ input, auth }) => {
    const profile = await updateOwnAuthorProfile(auth.actor, input);
    revalidatePath("/account/author");
    updateTag("authors");
    updateTag("posts");
    return { slug: profile.slug };
  },
});

export const updateAuthorAction = defineAction({
  name: "authors.update",
  access: { permissions: ["author.manage"] },
  input: adminAuthorSchema,
  rateLimit: { limit: 60, windowMs: 60 * 60_000 },
  handler: async ({ input, auth }) => {
    const profile = await updateAuthorAsAdmin(auth.actor, input);
    revalidatePath("/admin/authors");
    updateTag("authors");
    updateTag("posts");
    revalidatePath(`/admin/authors/${profile.id}`);
    return { slug: profile.slug };
  },
});

export const verifyAuthorAction = defineAction({
  name: "authors.verify",
  access: { permissions: ["author.verify"] },
  input: verifyAuthorSchema,
  rateLimit: { limit: 60, windowMs: 60 * 60_000 },
  handler: async ({ input, auth }) => {
    const profile = await setAuthorVerified(auth.actor, input);
    revalidatePath("/admin/authors");
    updateTag("authors");
    updateTag("posts");
    revalidatePath(`/admin/authors/${profile.id}`);
    return { verified: profile.verified };
  },
});
