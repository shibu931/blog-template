import "server-only";
import { Schema } from "mongoose";
import { defineModel } from "@/server/db/model";

const variantSchema = new Schema(
  { width: Number, height: Number, key: String, size: Number, format: String },
  { _id: false },
);

/** Library images (DATABASE_SCHEMA.md §1.4). Only images are accepted today. */
const mediaSchema = new Schema(
  {
    ownerUserId: { type: Schema.Types.ObjectId, required: true },
    kind: { type: String, enum: ["image"], default: "image" },
    originalName: { type: String, required: true, maxlength: 200 },
    mime: { type: String, required: true },
    size: { type: Number, required: true },
    checksum: { type: String, required: true },
    width: { type: Number, required: true },
    height: { type: Number, required: true },
    variants: { type: [variantSchema], default: [] },
    alt: { type: String, default: "", maxlength: 300 },
    caption: { type: String, default: "", maxlength: 300 },
    title: { type: String, default: "", maxlength: 150 },
    credit: { type: String, default: "", maxlength: 150 },
    tags: { type: [String], default: [] },
    status: { type: String, enum: ["ready"], default: "ready" },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: "media", versionKey: false },
);

mediaSchema.index({ deletedAt: 1, createdAt: -1, _id: -1 });
mediaSchema.index({ ownerUserId: 1, deletedAt: 1, createdAt: -1 });
mediaSchema.index({ ownerUserId: 1, checksum: 1 });
mediaSchema.index({ originalName: "text", alt: "text", caption: "text", title: "text" }, { default_language: "none" });

export const Media = defineModel("content", "Media", mediaSchema, "media");
