import "server-only";
import { Types } from "mongoose";
import { eachDay, type DayRange } from "@/lib/date-range";
import { escapeRegExp } from "@/lib/search-params";
import { can, type Actor } from "@/modules/rbac";
import { Sessions } from "@/modules/sessions";
import { cursorPaginate, type CursorPage, type SortDirection } from "@/server/db/pagination";
import { errors } from "@/server/errors";
import { Users, type UserStatus } from "./model";
import { toUserDTO, type UserDTO } from "./service";

/**
 * Read side of user management (admin tables and dashboard tiles). Every function checks
 * the actor's permission itself, so pages cannot forget it.
 */

export const USER_SORT_FIELDS = ["createdAt", "name", "username"] as const;
export type UserSortField = (typeof USER_SORT_FIELDS)[number];

export interface UserListQuery {
  q?: string;
  roleKey?: string;
  status?: UserStatus;
  sort: UserSortField;
  dir: SortDirection;
  after?: string;
  before?: string;
  limit?: number;
}

function requireUserRead(actor: Actor): void {
  if (!can(actor, "user.read")) throw errors.forbidden();
}

export async function listUsers(actor: Actor, query: UserListQuery): Promise<CursorPage<UserDTO>> {
  requireUserRead(actor);
  const filter: Record<string, unknown> = {};
  if (query.roleKey) filter.roleKey = query.roleKey;
  if (query.status) filter.status = query.status;
  if (query.q) {
    // Anchored, case-insensitive prefix match on stored-lowercase fields can use the
    // unique indexes; the display name match is a contains-search (small admin result sets).
    const text = escapeRegExp(query.q.toLowerCase());
    filter.$or = [
      { email: { $regex: `^${text}` } },
      { username: { $regex: `^${text}` } },
      { name: { $regex: escapeRegExp(query.q), $options: "i" } },
    ];
  }
  const page = await cursorPaginate<Parameters<typeof toUserDTO>[0] & Record<string, unknown>>(Users(), filter, {
    sortField: query.sort,
    sortDir: query.dir,
    limit: query.limit ?? 25,
    after: query.after,
    before: query.before,
  });
  return { ...page, items: page.items.map(toUserDTO) };
}

export interface AdminUserDetail {
  user: UserDTO;
  activeSessions: number;
}

export async function getUserForAdmin(actor: Actor, userId: string): Promise<AdminUserDetail | null> {
  requireUserRead(actor);
  if (!Types.ObjectId.isValid(userId)) return null;
  const doc = await Users().findById(userId).lean();
  if (!doc) return null;
  const activeSessions = await Sessions().countDocuments({ userId: doc._id, expiresAt: { $gt: new Date() } });
  return { user: toUserDTO(doc), activeSessions };
}

/** id → display name/username, for labelling ids in other tables (e.g. audit log actors). */
export async function getUserLabels(
  actor: Actor,
  ids: string[],
): Promise<Map<string, { name: string; username: string }>> {
  if (!can(actor, "user.read") && !can(actor, "audit.read")) throw errors.forbidden();
  const unique = [...new Set(ids)].filter((id) => Types.ObjectId.isValid(id));
  if (unique.length === 0) return new Map();
  const docs = await Users()
    .find({ _id: { $in: unique } }, { name: 1, username: 1 })
    .lean();
  return new Map(docs.map((d) => [d._id.toString(), { name: d.name, username: d.username }]));
}

export interface UserStats {
  total: number;
  suspended: number;
  newInRange: number;
  newInPreviousRange: number;
  activeSessions: number;
  /** Sign-ups per UTC day, zero-filled across the range. */
  signupsByDay: { day: string; count: number }[];
}

export async function getUserStats(actor: Actor, range: DayRange, previous: DayRange): Promise<UserStats> {
  requireUserRead(actor);
  const now = new Date();
  const [total, suspended, newInRange, newInPreviousRange, activeSessions, perDay] = await Promise.all([
    Users().estimatedDocumentCount(),
    Users().countDocuments({ status: "suspended" }),
    Users().countDocuments({ createdAt: { $gte: range.from, $lt: range.toExclusive } }),
    Users().countDocuments({ createdAt: { $gte: previous.from, $lt: previous.toExclusive } }),
    Sessions().countDocuments({ expiresAt: { $gt: now } }),
    Users().aggregate<{ _id: string; count: number }>([
      { $match: { createdAt: { $gte: range.from, $lt: range.toExclusive } } },
      {
        $group: {
          _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: "UTC" } },
          count: { $sum: 1 },
        },
      },
    ]),
  ]);
  const counts = new Map(perDay.map((r) => [r._id, r.count]));
  return {
    total,
    suspended,
    newInRange,
    newInPreviousRange,
    activeSessions,
    signupsByDay: eachDay(range).map((day) => ({ day, count: counts.get(day) ?? 0 })),
  };
}
