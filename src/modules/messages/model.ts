import "server-only";
import { Schema } from "mongoose";
import { defineModel } from "@/server/db/model";

/**
 * Contact form messages. Suspected spam carries `expireAt` and is removed 30 days later by a
 * TTL index; other messages stay until someone deletes them.
 */
const messageSchema = new Schema(
  {
    name: { type: String, required: true, maxlength: 80 },
    email: { type: String, required: true, maxlength: 200 },
    subject: { type: String, default: "", maxlength: 120 },
    message: { type: String, required: true, maxlength: 5000 },
    pageSlug: { type: String, required: true, maxlength: 80 },
    status: { type: String, enum: ["new", "read", "archived"], default: "new" },
    spam: { type: Boolean, default: false },
    spamReason: { type: String, default: "" },
    /** One-way hash of the sender's address (rate limiting and abuse checks only). */
    ipHash: { type: String, default: null },
    expireAt: { type: Date, default: undefined },
  },
  { timestamps: true, collection: "contactMessages" },
);
messageSchema.index({ spam: 1, status: 1, createdAt: -1 });
messageSchema.index({ expireAt: 1 }, { expireAfterSeconds: 0 });

export const ContactMessages = defineModel("content", "ContactMessage", messageSchema, "contactMessages");
