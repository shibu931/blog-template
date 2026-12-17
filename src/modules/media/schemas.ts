import { z } from "zod";
import { MAX_UPLOAD_BYTES } from "./shared";

const text = (max: number) => z.string().trim().max(max);
const objectId = z.string().regex(/^[a-f0-9]{24}$/, "Invalid id.");

export const uploadSchema = z.object({
  file: z.instanceof(File, { message: "Choose an image to upload." }),
});

export const updateMediaSchema = z.object({
  id: objectId,
  alt: text(300),
  caption: text(300),
  title: text(150),
  credit: text(150),
  tags: z.array(text(40).min(1)).max(20),
});
export type UpdateMediaInput = z.infer<typeof updateMediaSchema>;

export const mediaIdSchema = z.object({ id: objectId });

export const listMediaSchema = z.object({
  q: text(100).optional(),
  unused: z.boolean().optional(),
  before: z.string().max(64).optional(),
  limit: z.number().int().min(1).max(60).default(24),
});
export type ListMediaInput = z.input<typeof listMediaSchema>;

export { MAX_UPLOAD_BYTES };
