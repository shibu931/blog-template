import { z } from "zod";
import { slugSchema } from "@/lib/slug";

export const tagFieldsSchema = z.object({
  name: z.string().trim().min(1, "Enter a name.").max(50),
  slug: slugSchema.optional().or(z.literal("").transform(() => undefined)),
  description: z.string().trim().max(500).default(""),
});
export const updateTagSchema = tagFieldsSchema.extend({ id: z.string().regex(/^[a-f0-9]{24}$/) });

export interface TagDTO {
  id: string;
  name: string;
  slug: string;
  description: string;
  postCount: number;
  createdAt: string;
}
