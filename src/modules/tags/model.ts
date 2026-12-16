import "server-only";
import { Schema } from "mongoose";
import { defineModel } from "@/server/db/model";

const tagSchema = new Schema(
  {
    name: { type: String, required: true, maxlength: 50 },
    /** Lowercased name, for case-insensitive uniqueness and prefix search. */
    nameKey: { type: String, required: true, maxlength: 50 },
    slug: { type: String, required: true, maxlength: 80 },
    description: { type: String, default: "", maxlength: 500 },
    /** Non-deleted posts carrying this tag (maintained by the posts module). */
    postCount: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true, collection: "tags" },
);

tagSchema.index({ slug: 1 }, { unique: true });
tagSchema.index({ nameKey: 1 }, { unique: true });
tagSchema.index({ postCount: -1, _id: -1 });
tagSchema.index({ createdAt: -1, _id: -1 });

export const Tags = defineModel("content", "Tag", tagSchema, "tags");
