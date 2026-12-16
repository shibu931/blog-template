import { z } from "zod";
import { slugSchema } from "@/lib/slug";

/** Client-safe category input schemas. */
export const MAX_CATEGORY_DEPTH = 4; // levels: root (depth 0) … depth 3
export const CATEGORY_VISIBILITIES = ["public", "hidden"] as const;

const objectId = z.string().regex(/^[a-f0-9]{24}$/, "Invalid id.");

export const categoryFieldsSchema = z.object({
  name: z.string().trim().min(1, "Enter a name.").max(60),
  slug: slugSchema.optional().or(z.literal("").transform(() => undefined)),
  description: z.string().trim().max(1000).default(""),
  visibility: z.enum(CATEGORY_VISIBILITIES).default("public"),
  seoTitle: z.string().trim().max(70).default(""),
  seoDescription: z.string().trim().max(160).default(""),
});

export const createCategorySchema = categoryFieldsSchema.extend({
  parentId: objectId.nullable().default(null),
});

export const updateCategorySchema = categoryFieldsSchema.extend({ id: objectId });
export const moveCategorySchema = z.object({ id: objectId, parentId: objectId.nullable() });
export const reorderCategorySchema = z.object({ id: objectId, direction: z.enum(["up", "down"]) });
export const deleteCategorySchema = z.object({ id: objectId, reassignTo: objectId.nullable().default(null) });

export type CategoryFieldsInput = z.input<typeof categoryFieldsSchema>;

export interface CategoryNodeDTO {
  id: string;
  name: string;
  slug: string;
  path: string;
  depth: number;
  order: number;
  parentId: string | null;
  visibility: (typeof CATEGORY_VISIBILITIES)[number];
  description: string;
  seoTitle: string;
  seoDescription: string;
  postCount: number;
  /** Names from the root down to this category. */
  breadcrumb: string[];
  children: CategoryNodeDTO[];
}
