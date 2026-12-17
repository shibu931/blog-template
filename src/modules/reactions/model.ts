import "server-only";
import { Schema } from "mongoose";
import { defineModel } from "@/server/db/model";

/** Likes and bookmarks (DATABASE_SCHEMA.md §1.5). One row per (user, target, type). */
const reactionSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, required: true },
    targetType: { type: String, enum: ["post"], required: true },
    targetId: { type: Schema.Types.ObjectId, required: true },
    type: { type: String, enum: ["like", "bookmark"], required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: "reactions", versionKey: false },
);

reactionSchema.index({ userId: 1, targetType: 1, targetId: 1, type: 1 }, { unique: true });
reactionSchema.index({ targetId: 1, type: 1 });
reactionSchema.index({ userId: 1, type: 1, createdAt: -1, _id: -1 });

export const Reactions = defineModel("content", "Reaction", reactionSchema, "reactions");
