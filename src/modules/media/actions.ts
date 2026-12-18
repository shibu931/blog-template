"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { countPostsUsingMedia, getMediaUsage, listUsedMediaIds } from "@/modules/posts";
import { isMediaUsedByTheme } from "@/modules/themes";
import { defineAction } from "@/server/actions/define-action";
import { errors } from "@/server/errors";
import { MAX_UPLOAD_BYTES, type MediaListItem } from "./shared";
import { listMediaSchema, mediaIdSchema, updateMediaSchema } from "./schemas";
import { deleteMedia, listMedia, updateMedia, uploadMedia } from "./service";

const refresh = () => revalidatePath("/admin/media");

export const uploadMediaAction = defineAction({
  name: "media.upload",
  access: { permissions: ["media.upload"] },
  input: z.instanceof(FormData),
  rateLimit: { limit: 40, windowMs: 60 * 60_000 },
  handler: async ({ input, auth }) => {
    const file = input.get("file");
    if (!(file instanceof File)) throw errors.validation("Choose an image to upload.", { file: ["Choose an image."] });
    if (file.size > MAX_UPLOAD_BYTES) throw errors.payloadTooLarge("Images can be at most 4 MB.");
    const media = await uploadMedia(auth.actor, { bytes: new Uint8Array(await file.arrayBuffer()), name: file.name });
    refresh();
    return { ...media, usageCount: 0 } satisfies MediaListItem;
  },
});

export const listMediaAction = defineAction({
  name: "media.list",
  access: { authenticated: true },
  input: listMediaSchema.extend({ unused: z.boolean().optional() }),
  rateLimit: { limit: 240, windowMs: 60_000 },
  handler: async ({ input, auth }) => {
    const excludeIds = input.unused ? await listUsedMediaIds() : undefined;
    const page = await listMedia(auth.actor, input, { excludeIds });
    const usage = await getMediaUsage(page.items.map((m) => m.id));
    return {
      items: page.items.map((m): MediaListItem => ({ ...m, usageCount: usage.get(m.id) ?? 0 })),
      nextBefore: page.nextBefore,
    };
  },
});

export const updateMediaAction = defineAction({
  name: "media.update",
  access: { authenticated: true },
  input: updateMediaSchema,
  rateLimit: { limit: 120, windowMs: 60 * 60_000 },
  handler: async ({ input, auth }) => {
    const media = await updateMedia(auth.actor, input);
    refresh();
    return media;
  },
});

export const deleteMediaAction = defineAction({
  name: "media.delete",
  access: { authenticated: true },
  input: mediaIdSchema,
  rateLimit: { limit: 60, windowMs: 60 * 60_000 },
  handler: async ({ input, auth }) => {
    const [posts, logo] = await Promise.all([countPostsUsingMedia(input.id), isMediaUsedByTheme(input.id)]);
    await deleteMedia(auth.actor, input.id, posts, logo);
    refresh();
    return null;
  },
});
