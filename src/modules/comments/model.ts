import "server-only";
import { Schema } from "mongoose";
import { defineModel } from "@/server/db/model";

export const COMMENT_STATUSES = ["pending", "published", "rejected", "spam"] as const;

/** Comments on public posts (DATABASE_SCHEMA.md §1.5). Registered users only. */
const commentSchema = new Schema(
  {
    postId: { type: Schema.Types.ObjectId, required: true },
    authorUserId: { type: Schema.Types.ObjectId, required: true },
    parentId: { type: Schema.Types.ObjectId, default: null },
    rootId: { type: Schema.Types.ObjectId, default: null },
    depth: { type: Number, min: 0, max: 2, default: 0 },
    body: { type: String, required: true, maxlength: 2000 },
    status: { type: String, enum: COMMENT_STATUSES, required: true },
    holdReason: { type: String, default: "" },
    editedAt: { type: Date, default: null },
    moderatedBy: { type: Schema.Types.ObjectId, default: null },
    moderatedAt: { type: Date, default: null },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: "comments", versionKey: false },
);

commentSchema.index({ postId: 1, createdAt: 1, _id: 1 });
commentSchema.index({ authorUserId: 1, createdAt: -1, _id: -1 });
commentSchema.index({ status: 1, createdAt: -1, _id: -1 });
commentSchema.index({ authorUserId: 1, postId: 1, status: 1 });

export const Comments = defineModel("content", "Comment", commentSchema, "comments");
