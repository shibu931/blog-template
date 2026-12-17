"use server";

import { revalidatePath, updateTag } from "next/cache";
import { z } from "zod";
import { defineAction } from "@/server/actions/define-action";
import {
  createDraftFromImport,
  deleteSource,
  setImportRights,
  detectSource,
  getImport,
  listImports,
  listSources,
  retryImport,
  runImport,
  saveSource,
} from "./service";
import {
  createDraftSchema,
  detectSourceSchema,
  setRightsSchema,
  IMPORT_STATUSES,
  runImportSchema,
  sourceSchema,
} from "./shared";

/** Every action requires `importer.manage` (Super Admin only); the service checks it again. */
const access = { permissions: ["importer.manage"] } as { permissions: ["importer.manage"] };
const objectId = z.string().regex(/^[a-f0-9]{24}$/);

export const detectSourceAction = defineAction({
  name: "importer.detect",
  access,
  input: detectSourceSchema,
  rateLimit: { limit: 300, windowMs: 60 * 60_000 },
  handler: async ({ input, auth }) => detectSource(auth.actor, input.url),
});

export const runImportAction = defineAction({
  name: "importer.run",
  access,
  input: runImportSchema,
  rateLimit: { limit: 60, windowMs: 60 * 60_000 },
  handler: async ({ input, auth }) => {
    const result = await runImport(auth.actor, input);
    revalidatePath("/admin/importer");
    return result;
  },
});

export const retryImportAction = defineAction({
  name: "importer.retry",
  access,
  input: z.object({ id: objectId }),
  rateLimit: { limit: 60, windowMs: 60 * 60_000 },
  handler: async ({ input, auth }) => {
    const result = await retryImport(auth.actor, input.id);
    revalidatePath("/admin/importer");
    return result;
  },
});

export const getImportAction = defineAction({
  name: "importer.get",
  access,
  input: z.object({ id: objectId }),
  rateLimit: { limit: 600, windowMs: 60 * 60_000 },
  handler: async ({ input, auth }) => getImport(auth.actor, input.id),
});

export const listImportsAction = defineAction({
  name: "importer.list",
  access,
  input: z.object({ status: z.enum(IMPORT_STATUSES).optional(), page: z.number().int().min(1).max(10_000).optional() }),
  rateLimit: { limit: 600, windowMs: 60 * 60_000 },
  handler: async ({ input, auth }) => listImports(auth.actor, input),
});

export const listSourcesAction = defineAction({
  name: "importer.sources",
  access,
  input: z.object({}),
  rateLimit: { limit: 600, windowMs: 60 * 60_000 },
  handler: async ({ auth }) => listSources(auth.actor),
});

export const saveSourceAction = defineAction({
  name: "importer.saveSource",
  access,
  input: sourceSchema.extend({ id: objectId.optional() }),
  rateLimit: { limit: 120, windowMs: 60 * 60_000 },
  handler: async ({ input, auth }) => {
    const { id, ...rest } = input;
    const saved = await saveSource(auth.actor, rest, id);
    revalidatePath("/admin/importer");
    return saved;
  },
});

export const deleteSourceAction = defineAction({
  name: "importer.deleteSource",
  access,
  input: z.object({ id: objectId }),
  rateLimit: { limit: 120, windowMs: 60 * 60_000 },
  handler: async ({ input, auth }) => {
    await deleteSource(auth.actor, input.id);
    revalidatePath("/admin/importer");
    return { id: input.id };
  },
});

export const createDraftAction = defineAction({
  name: "importer.draft",
  access,
  input: createDraftSchema,
  rateLimit: { limit: 60, windowMs: 60 * 60_000 },
  handler: async ({ input, auth }) => {
    const result = await createDraftFromImport(auth.actor, input);
    revalidatePath("/admin/importer");
    revalidatePath("/admin/posts");
    return result;
  },
});

export const setRightsAction = defineAction({
  name: "importer.rights",
  access,
  input: setRightsSchema,
  rateLimit: { limit: 120, windowMs: 60 * 60_000 },
  handler: async ({ input, auth }) => {
    const result = await setImportRights(auth.actor, input);
    revalidatePath("/admin/importer");
    if (result.item.postId) {
      revalidatePath("/admin/posts");
      revalidatePath(`/admin/posts/${result.item.postId}`);
    }
    if (result.unscheduled) {
      // A scheduled post's public copy was removed.
      revalidatePath("/content/[slug]", "page");
      updateTag("posts");
    }
    return result;
  },
});
