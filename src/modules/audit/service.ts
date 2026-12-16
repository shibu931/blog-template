import "server-only";
import type { ClientSession } from "mongoose";
import type { Actor } from "@/modules/rbac";
import { AuditLogs } from "./model";

export interface AuditEntry {
  actor: Actor | null;
  /** Dotted verb, e.g. "user.suspended", "auth.signed_in". */
  action: string;
  targetType: string;
  targetId?: string | null;
  changes?: Record<string, [unknown, unknown]> | null;
  meta?: Record<string, unknown> | null;
  ipHash?: string | null;
  requestId?: string | null;
}

/**
 * Record an audit entry. Pass the transaction session when the audited change is
 * transactional so the entry commits (or rolls back) with it.
 */
export async function recordAudit(entry: AuditEntry, session?: ClientSession): Promise<void> {
  await AuditLogs().create(
    [
      {
        actorUserId: entry.actor?.userId ?? null,
        actorRole: entry.actor?.roleKey ?? null,
        action: entry.action,
        targetType: entry.targetType,
        targetId: entry.targetId ?? null,
        changes: entry.changes ?? null,
        meta: entry.meta ?? null,
        ipHash: entry.ipHash ?? null,
        requestId: entry.requestId ?? null,
      },
    ],
    { session },
  );
}
