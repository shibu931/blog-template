import "server-only";
import { Schema } from "mongoose";
import { defineModel } from "@/server/db/model";
import { ALL_PERMISSIONS } from "./permissions";

const roleSchema = new Schema(
  {
    key: { type: String, required: true, match: /^[a-z][a-z0-9_]{1,39}$/ },
    name: { type: String, required: true, maxlength: 60 },
    description: { type: String, default: "", maxlength: 300 },
    rank: { type: Number, required: true, min: 1, max: 100 },
    permissions: {
      type: [{ type: String, enum: ALL_PERMISSIONS }],
      default: [],
      validate: { validator: (v: string[]) => new Set(v).size === v.length, message: "Duplicate permissions" },
    },
    isSystem: { type: Boolean, required: true, default: false },
  },
  { timestamps: true, collection: "roles" },
);
roleSchema.index({ key: 1 }, { unique: true });

export const Roles = defineModel("content", "Role", roleSchema, "roles");

/** Read-only mirror of the code catalog, for admin UIs. Synced by `npm run seed`. */
const permissionSchema = new Schema(
  {
    _id: { type: String, required: true },
    group: { type: String, required: true },
    label: { type: String, required: true },
  },
  { collection: "permissions", versionKey: false },
);

export const Permissions = defineModel("content", "Permission", permissionSchema, "permissions");
