import "server-only";
import { Schema } from "mongoose";
import { defineModel } from "@/server/db/model";

/**
 * Public author profile, 1:1 with a user (DATABASE_SCHEMA.md §1.2). Public pages read
 * authors, never users. Created on a user's first post; the author edits it, an admin
 * can edit and verify it (Phase 6).
 */
const socialsSchema = new Schema(
  {
    website: { type: String, default: "" },
    twitter: { type: String, default: "" },
    github: { type: String, default: "" },
    linkedin: { type: String, default: "" },
    mastodon: { type: String, default: "" },
  },
  { _id: false },
);

const authorSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, required: true },
    slug: { type: String, required: true, lowercase: true, maxlength: 80 },
    displayName: { type: String, required: true, maxlength: 80 },
    bio: { type: String, default: "", maxlength: 2000 },
    expertise: { type: [String], default: [] },
    socials: { type: socialsSchema, default: () => ({}) },
    verified: { type: Boolean, default: false },
    verifiedAt: { type: Date, default: null },
    verifiedBy: { type: Schema.Types.ObjectId, default: null },
    followerCount: { type: Number, default: 0, min: 0 },
    status: { type: String, enum: ["active", "suspended"], default: "active" },
    joinedAt: { type: Date, required: true, default: () => new Date() },
  },
  { timestamps: true, collection: "authors" },
);

authorSchema.index({ userId: 1 }, { unique: true });
authorSchema.index({ slug: 1 }, { unique: true });
authorSchema.index({ displayName: 1, _id: 1 });
authorSchema.index({ followerCount: -1, _id: -1 });
authorSchema.index({ joinedAt: -1, _id: -1 });

export const Authors = defineModel("content", "Author", authorSchema, "authors");
