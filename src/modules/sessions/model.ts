import "server-only";
import { Schema } from "mongoose";
import { defineModel } from "@/server/db/model";

/**
 * Server-side sessions. Only SHA-256(token) is stored; the token itself exists only in
 * the user's cookie. Expired sessions are removed by the TTL index.
 */
const sessionSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, required: true },
    tokenHash: { type: String, required: true },
    expiresAt: { type: Date, required: true },
    lastUsedAt: { type: Date, required: true, default: () => new Date() },
    ipPrefix: { type: String, default: null },
    userAgent: { type: String, default: null, maxlength: 80 },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: "sessions" },
);

sessionSchema.index({ tokenHash: 1 }, { unique: true });
sessionSchema.index({ userId: 1, lastUsedAt: -1 });
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const Sessions = defineModel("content", "Session", sessionSchema, "sessions");
