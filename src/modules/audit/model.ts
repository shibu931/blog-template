import "server-only";
import { Schema } from "mongoose";
import { defineModel } from "@/server/db/model";

/**
 * Append-only audit trail (DATABASE_SCHEMA.md §1.9). The application exposes no update
 * or delete path for these documents.
 */
const auditLogSchema = new Schema(
  {
    at: { type: Date, required: true, default: () => new Date() },
    actorUserId: { type: Schema.Types.ObjectId, default: null },
    actorRole: { type: String, default: null },
    action: { type: String, required: true, maxlength: 80 },
    targetType: { type: String, required: true, maxlength: 40 },
    targetId: { type: String, default: null },
    /** field → [before, after]; sensitive fields must be redacted by the caller. */
    changes: { type: Schema.Types.Mixed, default: null },
    meta: { type: Schema.Types.Mixed, default: null },
    ipHash: { type: String, default: null },
    requestId: { type: String, default: null },
  },
  { collection: "auditLogs", versionKey: false },
);

auditLogSchema.index({ at: -1 });
auditLogSchema.index({ targetType: 1, targetId: 1, at: -1 });
auditLogSchema.index({ actorUserId: 1, at: -1 });
auditLogSchema.index({ action: 1, at: -1 });

export const AuditLogs = defineModel("content", "AuditLog", auditLogSchema, "auditLogs");
