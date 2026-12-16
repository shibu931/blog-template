import "server-only";
import { Schema } from "mongoose";
import { defineModel } from "@/server/db/model";

export const USER_STATUSES = ["active", "suspended"] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

const userSchema = new Schema(
  {
    email: { type: String, required: true, lowercase: true, trim: true, maxlength: 254 },
    username: { type: String, required: true, lowercase: true, trim: true, maxlength: 30 },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    passwordHash: { type: String, required: true, select: false },
    roleKey: { type: String, required: true },
    status: { type: String, enum: USER_STATUSES, required: true, default: "active" },
    suspension: {
      type: new Schema(
        {
          reason: { type: String, required: true, maxlength: 500 },
          by: { type: Schema.Types.ObjectId, required: true },
          at: { type: Date, required: true },
          until: { type: Date, default: null },
        },
        { _id: false },
      ),
      default: null,
    },
    authorId: { type: Schema.Types.ObjectId, default: null },
    preferences: {
      editorMode: { type: String, enum: ["simple", "advanced"], default: "simple" },
      colorScheme: { type: String, enum: ["system", "light", "dark"], default: "system" },
    },
    passwordChangedAt: { type: Date, default: null },
    lastLoginAt: { type: Date, default: null },
  },
  { timestamps: true, collection: "users" },
);

userSchema.index({ email: 1 }, { unique: true });
userSchema.index({ username: 1 }, { unique: true });
userSchema.index({ roleKey: 1, status: 1 });
userSchema.index({ createdAt: -1 });

export const Users = defineModel("content", "User", userSchema, "users");
