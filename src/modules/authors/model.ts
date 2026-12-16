import "server-only";
import { Schema } from "mongoose";
import { defineModel } from "@/server/db/model";

/**
 * Public author profile, 1:1 with a user (DATABASE_SCHEMA.md §1.2). Public pages read
 * authors, never users. Phase 4 creates the profile on a user's first post; profile
 * editing, verification, social links and stats arrive in Phase 6.
 */
const authorSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, required: true },
    slug: { type: String, required: true, lowercase: true, maxlength: 80 },
    displayName: { type: String, required: true, maxlength: 80 },
    bio: { type: String, default: "", maxlength: 2000 },
    status: { type: String, enum: ["active", "suspended"], default: "active" },
    joinedAt: { type: Date, required: true, default: () => new Date() },
  },
  { timestamps: true, collection: "authors" },
);

authorSchema.index({ userId: 1 }, { unique: true });
authorSchema.index({ slug: 1 }, { unique: true });

export const Authors = defineModel("content", "Author", authorSchema, "authors");
