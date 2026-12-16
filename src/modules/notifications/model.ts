import "server-only";
import { Schema } from "mongoose";
import { defineModel } from "@/server/db/model";

/**
 * In-app notifications (DATABASE_SCHEMA.md §1.9). Email delivery and per-type preferences
 * arrive in Phase 8; `emailStatus` is reserved for that.
 */
const notificationSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, required: true },
    type: { type: String, required: true, maxlength: 60 },
    title: { type: String, required: true, maxlength: 140 },
    body: { type: String, default: null, maxlength: 1000 },
    /** Same-site path only (validated on write). */
    link: { type: String, default: null, maxlength: 512 },
    data: { type: Schema.Types.Mixed, default: null },
    readAt: { type: Date, default: null },
    emailStatus: { type: String, enum: ["pending", "sent", "skipped", "failed", null], default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: "notifications", versionKey: false },
);

notificationSchema.index({ userId: 1, readAt: 1, createdAt: -1 });
notificationSchema.index({ userId: 1, createdAt: -1 });
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: 180 * 86_400 });

export const Notifications = defineModel("content", "Notification", notificationSchema, "notifications");
