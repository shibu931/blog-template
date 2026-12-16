import "server-only";
import { Schema } from "mongoose";
import { defineModel } from "@/server/db/model";

/** A signed-in user following an author (DATABASE_SCHEMA.md §1.5). Unique per pair. */
const followSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, required: true },
    authorId: { type: Schema.Types.ObjectId, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: "follows", versionKey: false },
);

followSchema.index({ userId: 1, authorId: 1 }, { unique: true });
followSchema.index({ authorId: 1, createdAt: -1 });
followSchema.index({ userId: 1, createdAt: -1, _id: -1 });

export const Follows = defineModel("content", "Follow", followSchema, "follows");
