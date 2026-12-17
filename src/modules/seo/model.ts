import "server-only";
import { Schema } from "mongoose";
import { defineModel } from "@/server/db/model";

/**
 * Result of the last link check per URL (Phase 11). Overwritten each run; no history kept.
 * One row with kind "run" records when the last check finished (even when there was nothing to check).
 */
const linkCheckSchema = new Schema(
  {
    url: { type: String, required: true, maxlength: 2048 },
    kind: { type: String, enum: ["internal", "external", "run"], required: true },
    ok: { type: Boolean, required: true },
    status: { type: Number, default: null },
    detail: { type: String, default: "", maxlength: 200 },
    postIds: { type: [Schema.Types.ObjectId], default: [] },
    checkedAt: { type: Date, required: true },
  },
  { collection: "seoLinkChecks" },
);
linkCheckSchema.index({ url: 1 }, { unique: true });
linkCheckSchema.index({ ok: 1, postIds: 1 });

export const SeoLinkChecks = defineModel("content", "SeoLinkCheck", linkCheckSchema, "seoLinkChecks");
