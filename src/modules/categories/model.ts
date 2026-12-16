import "server-only";
import { Schema } from "mongoose";
import { defineModel } from "@/server/db/model";
import { CATEGORY_VISIBILITIES } from "./schemas";

/**
 * Category tree with materialized ancestors (DATABASE_SCHEMA.md §1.3). `path` is the slug
 * chain ("technology/ai") and is unique. Posts store only `categoryId`; filtering by a
 * parent includes descendants by resolving subtree ids from this collection.
 */
const categorySchema = new Schema(
  {
    name: { type: String, required: true, maxlength: 60 },
    slug: { type: String, required: true, maxlength: 80 },
    description: { type: String, default: "", maxlength: 1000 },
    parentId: { type: Schema.Types.ObjectId, default: null },
    ancestors: {
      type: [new Schema({ _id: Schema.Types.ObjectId, slug: String, name: String }, { _id: false })],
      default: [],
    },
    path: { type: String, required: true, maxlength: 400 },
    depth: { type: Number, required: true, min: 0 },
    order: { type: Number, required: true, default: 0 },
    visibility: { type: String, enum: CATEGORY_VISIBILITIES, default: "public" },
    seo: {
      title: { type: String, default: "", maxlength: 70 },
      description: { type: String, default: "", maxlength: 160 },
    },
    /** Non-deleted posts assigned directly to this category (maintained by the posts module). */
    postCount: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true, collection: "categories" },
);

categorySchema.index({ path: 1 }, { unique: true });
categorySchema.index({ parentId: 1, slug: 1 }, { unique: true });
categorySchema.index({ parentId: 1, order: 1 });
categorySchema.index({ "ancestors._id": 1 });

export const Categories = defineModel("content", "Category", categorySchema, "categories");
