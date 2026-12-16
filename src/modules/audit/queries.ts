import "server-only";
import { Types } from "mongoose";
import type { DayRange } from "@/lib/date-range";
import { can, type Actor } from "@/modules/rbac";
import { cursorPaginate, type CursorPage } from "@/server/db/pagination";
import { errors } from "@/server/errors";
import { AuditLogs } from "./model";

/** Read side of the audit log. Append-only: there is no update or delete API. */

export interface AuditLogDTO {
  id: string;
  at: Date;
  actorUserId: string | null;
  actorRole: string | null;
  action: string;
  targetType: string;
  targetId: string | null;
  changes: Record<string, [unknown, unknown]> | null;
  meta: Record<string, unknown> | null;
  requestId: string | null;
}

export interface AuditLogQuery {
  action?: string;
  actorUserId?: string;
  targetType?: string;
  targetId?: string;
  range?: DayRange;
  after?: string;
  before?: string;
  limit?: number;
}

type AuditDoc = {
  _id: Types.ObjectId;
  at: Date;
  actorUserId?: Types.ObjectId | null;
  actorRole?: string | null;
  action: string;
  targetType: string;
  targetId?: string | null;
  changes?: Record<string, [unknown, unknown]> | null;
  meta?: Record<string, unknown> | null;
  requestId?: string | null;
};

function toDTO(doc: AuditDoc): AuditLogDTO {
  return {
    id: doc._id.toString(),
    at: doc.at,
    actorUserId: doc.actorUserId?.toString() ?? null,
    actorRole: doc.actorRole ?? null,
    action: doc.action,
    targetType: doc.targetType,
    targetId: doc.targetId ?? null,
    changes: doc.changes ?? null,
    meta: doc.meta ?? null,
    requestId: doc.requestId ?? null,
  };
}

function requireAuditRead(actor: Actor): void {
  if (!can(actor, "audit.read")) throw errors.forbidden();
}

export async function listAuditLogs(actor: Actor, query: AuditLogQuery): Promise<CursorPage<AuditLogDTO>> {
  requireAuditRead(actor);
  const filter: Record<string, unknown> = {};
  if (query.action) filter.action = query.action;
  if (query.actorUserId) {
    if (!Types.ObjectId.isValid(query.actorUserId)) return { items: [], nextCursor: null, prevCursor: null };
    filter.actorUserId = new Types.ObjectId(query.actorUserId);
  }
  if (query.targetType) filter.targetType = query.targetType;
  if (query.targetId) filter.targetId = query.targetId;
  if (query.range) filter.at = { $gte: query.range.from, $lt: query.range.toExclusive };
  const page = await cursorPaginate<AuditDoc & Record<string, unknown>>(AuditLogs(), filter, {
    sortField: "at",
    sortDir: "desc",
    limit: query.limit ?? 50,
    after: query.after,
    before: query.before,
  });
  return { ...page, items: page.items.map(toDTO) };
}

/** Distinct action names, for the filter menu. */
export async function listAuditActions(actor: Actor): Promise<string[]> {
  requireAuditRead(actor);
  const actions = (await AuditLogs().distinct("action")) as string[];
  return actions.sort();
}

export async function countAuditEvents(actor: Actor, range: DayRange): Promise<number> {
  requireAuditRead(actor);
  return AuditLogs().countDocuments({ at: { $gte: range.from, $lt: range.toExclusive } });
}
