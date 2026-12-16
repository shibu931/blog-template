import "server-only";
import { Schema } from "mongoose";
import { defineModel } from "@/server/db/model";

/**
 * Sign-in attempts, for lockout and monitoring. Identifiers and IPs are stored only as
 * keyed hashes (AUTH_SECRET). Kept 30 days.
 */
const loginAttemptSchema = new Schema(
  {
    identifierHash: { type: String, required: true },
    ipHash: { type: String, default: null },
    userId: { type: Schema.Types.ObjectId, default: null },
    success: { type: Boolean, required: true },
    reason: { type: String, enum: ["ok", "bad_credentials", "suspended", "locked"], required: true },
    at: { type: Date, required: true, default: () => new Date() },
  },
  { collection: "loginAttempts", versionKey: false },
);
loginAttemptSchema.index({ identifierHash: 1, at: -1 });
loginAttemptSchema.index({ ipHash: 1, at: -1 });
loginAttemptSchema.index({ at: 1 }, { expireAfterSeconds: 30 * 24 * 3600 });

export const LoginAttempts = defineModel("content", "LoginAttempt", loginAttemptSchema, "loginAttempts");

/**
 * Single-use, admin-issued password reset tokens (decision D2: no email-based reset).
 * Stored hashed; removed by TTL after expiry.
 */
const resetTokenSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, required: true },
    purpose: { type: String, enum: ["password_reset"], required: true, default: "password_reset" },
    tokenHash: { type: String, required: true },
    issuedBy: { type: Schema.Types.ObjectId, default: null },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: "verificationTokens" },
);
resetTokenSchema.index({ tokenHash: 1 }, { unique: true });
resetTokenSchema.index({ userId: 1, purpose: 1 });
resetTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const ResetTokens = defineModel("content", "VerificationToken", resetTokenSchema, "verificationTokens");
