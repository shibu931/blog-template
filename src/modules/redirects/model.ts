import "server-only";
import { Schema } from "mongoose";
import { defineModel } from "@/server/db/model";

/**
 * Path redirects (DATABASE_SCHEMA.md §1.8). Phase 4 writes `slug_change` redirects when a
 * live post's URL changes; the manager UI and public resolution arrive in Phases 7/11.
 * Invariant: no chains (every `to` is a final destination) and no loops.
 */
const redirectSchema = new Schema(
  {
    from: { type: String, required: true, maxlength: 512 },
    to: { type: String, required: true, maxlength: 512 },
    type: { type: Number, enum: [301, 302], default: 301 },
    source: { type: String, enum: ["manual", "slug_change", "import"], required: true },
    hits: { type: Number, default: 0 },
    lastHitAt: { type: Date, default: null },
    enabled: { type: Boolean, default: true },
  },
  { timestamps: true, collection: "redirects" },
);

redirectSchema.index({ from: 1 }, { unique: true });
redirectSchema.index({ to: 1 });

export const Redirects = defineModel("content", "Redirect", redirectSchema, "redirects");
