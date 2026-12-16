import "server-only";
import { Types, type ClientSession } from "mongoose";
import { safeRedirectPath } from "@/lib/safe-redirect";
import type { Actor } from "@/modules/rbac";
import { cursorPaginate, type CursorPage } from "@/server/db/pagination";
import { Notifications } from "./model";
import type { NotificationDTO } from "./shared";

export interface NewNotification {
  type: string;
  title: string;
  body?: string | null;
  /** Same-site path; anything else is dropped. */
  link?: string | null;
  data?: Record<string, unknown> | null;
}

type NotificationDoc = {
  _id: Types.ObjectId;
  type: string;
  title: string;
  body?: string | null;
  link?: string | null;
  readAt?: Date | null;
  createdAt: Date;
};

function toDTO(doc: NotificationDoc): NotificationDTO {
  return {
    id: doc._id.toString(),
    type: doc.type,
    title: doc.title,
    body: doc.body ?? null,
    link: doc.link ?? null,
    read: !!doc.readAt,
    createdAt: doc.createdAt.toISOString(),
  };
}

function cleanLink(link: string | null | undefined): string | null {
  if (!link) return null;
  const safe = safeRedirectPath(link, "");
  return safe || null;
}

/**
 * Creates a notification for a user. Internal API for other modules: callers decide who
 * is notified; there is no action that lets a user notify someone else.
 */
export async function notifyUser(userId: string, n: NewNotification, session?: ClientSession): Promise<void> {
  await Notifications().create(
    [
      {
        userId: new Types.ObjectId(userId),
        type: n.type,
        title: n.title,
        body: n.body ?? null,
        link: cleanLink(n.link),
        data: n.data ?? null,
      },
    ],
    { session },
  );
}

/** Latest notifications of the actor (the bell). */
export async function listRecentNotifications(actor: Actor, limit = 10): Promise<NotificationDTO[]> {
  const docs = await Notifications()
    .find({ userId: actor.userId })
    .sort({ createdAt: -1, _id: -1 })
    .limit(Math.min(Math.max(limit, 1), 50))
    .lean<NotificationDoc[]>();
  return docs.map(toDTO);
}

/** Paginated history of the actor's notifications. */
export async function listNotifications(
  actor: Actor,
  opts: { unreadOnly: boolean; after?: string; before?: string; limit?: number },
): Promise<CursorPage<NotificationDTO>> {
  const filter: Record<string, unknown> = { userId: new Types.ObjectId(actor.userId) };
  if (opts.unreadOnly) filter.readAt = null;
  const page = await cursorPaginate<NotificationDoc & Record<string, unknown>>(Notifications(), filter, {
    sortField: "createdAt",
    sortDir: "desc",
    limit: opts.limit ?? 25,
    after: opts.after,
    before: opts.before,
  });
  return { ...page, items: page.items.map(toDTO) };
}

export async function countUnreadNotifications(actor: Actor): Promise<number> {
  // Capped: the badge shows "99+" beyond this, so counting further is wasted work.
  return Notifications().countDocuments({ userId: actor.userId, readAt: null }, { limit: 100 });
}

/** Marks the actor's own notifications read. `ids` omitted = all. Returns how many changed. */
export async function markNotificationsRead(actor: Actor, ids?: string[]): Promise<number> {
  const filter: Record<string, unknown> = { userId: actor.userId, readAt: null };
  if (ids) filter._id = { $in: ids.map((id) => new Types.ObjectId(id)) };
  const res = await Notifications().updateMany(filter, { $set: { readAt: new Date() } });
  return res.modifiedCount;
}
