import "server-only";
import { Schema } from "mongoose";
import { defineModel } from "@/server/db/model";

/**
 * Site theme (DATABASE_SCHEMA.md §1.8): one document with a draft, the published config
 * and a bounded version history. Configs are validated with `themeConfigSchema` on every
 * write and again on read, so a bad stored value falls back to a preset instead of breaking
 * the site.
 */
const versionSchema = new Schema(
  {
    version: { type: Number, required: true },
    config: { type: Schema.Types.Mixed, required: true },
    publishedAt: { type: Date, required: true },
    publishedBy: { type: Schema.Types.ObjectId, default: null },
    note: { type: String, default: "" },
  },
  { _id: false, minimize: false },
);

const themeSchema = new Schema(
  {
    key: { type: String, required: true, default: "site" },
    draft: { type: Schema.Types.Mixed, default: null },
    published: { type: Schema.Types.Mixed, default: null },
    version: { type: Number, default: 0 },
    versions: { type: [versionSchema], default: [] },
  },
  { timestamps: true, collection: "themes", minimize: false },
);

themeSchema.index({ key: 1 }, { unique: true });

export const Themes = defineModel("content", "Theme", themeSchema, "themes");
