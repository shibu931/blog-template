import "server-only";
import type { ClientSession } from "mongoose";
import { Types } from "mongoose";
import { generateToken, hashToken } from "@/server/crypto/tokens";
import { Sessions } from "./model";

export const SESSION_TTL_MS = 30 * 24 * 3600_000;
/** Extend the session when less than this much lifetime remains (sliding expiry). */
export const SESSION_REFRESH_THRESHOLD_MS = 15 * 24 * 3600_000;
/** Avoid a write on every request: lastUsedAt is updated at most this often. */
const LAST_USED_RESOLUTION_MS = 5 * 60_000;

export interface SessionRecord {
  id: string;
  userId: string;
  expiresAt: Date;
  createdAt: Date;
  lastUsedAt: Date;
  ipPrefix: string | null;
  userAgent: string | null;
}

function toRecord(doc: {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  expiresAt: Date;
  createdAt?: Date;
  lastUsedAt: Date;
  ipPrefix?: string | null;
  userAgent?: string | null;
}): SessionRecord {
  return {
    id: doc._id.toString(),
    userId: doc.userId.toString(),
    expiresAt: doc.expiresAt,
    createdAt: doc.createdAt ?? doc.lastUsedAt,
    lastUsedAt: doc.lastUsedAt,
    ipPrefix: doc.ipPrefix ?? null,
    userAgent: doc.userAgent ?? null,
  };
}

export async function createSession(
  userId: string,
  meta: { ipPrefix: string | null; userAgent: string | null },
  session?: ClientSession,
): Promise<{ token: string; record: SessionRecord }> {
  const token = generateToken();
  const now = Date.now();
  const [doc] = await Sessions().create(
    [
      {
        userId: new Types.ObjectId(userId),
        tokenHash: hashToken(token),
        expiresAt: new Date(now + SESSION_TTL_MS),
        lastUsedAt: new Date(now),
        ipPrefix: meta.ipPrefix,
        userAgent: meta.userAgent?.slice(0, 80) ?? null,
      },
    ],
    { session },
  );
  return { token, record: toRecord(doc!) };
}

/**
 * Look up a session by its cookie token. Returns null for unknown or expired sessions
 * (the TTL monitor runs about once a minute, so expiry is also checked here).
 * Slides the expiry forward when it is within the refresh threshold.
 */
export async function validateSessionToken(
  token: string,
  now = Date.now(),
): Promise<{ record: SessionRecord; refreshed: boolean } | null> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const doc = await Sessions()
    .findOne({ tokenHash: hashToken(token) })
    .lean();
  if (!doc) return null;
  if (doc.expiresAt.getTime() <= now) {
    await Sessions().deleteOne({ _id: doc._id });
    return null;
  }

  const update: Record<string, Date> = {};
  let refreshed = false;
  if (doc.expiresAt.getTime() - now < SESSION_REFRESH_THRESHOLD_MS) {
    update.expiresAt = new Date(now + SESSION_TTL_MS);
    refreshed = true;
  }
  if (now - doc.lastUsedAt.getTime() > LAST_USED_RESOLUTION_MS) update.lastUsedAt = new Date(now);
  if (Object.keys(update).length) {
    await Sessions().updateOne({ _id: doc._id }, { $set: update });
    Object.assign(doc, update);
  }
  return { record: toRecord(doc), refreshed };
}

export async function listUserSessions(userId: string): Promise<SessionRecord[]> {
  const docs = await Sessions()
    .find({ userId: new Types.ObjectId(userId), expiresAt: { $gt: new Date() } })
    .sort({ lastUsedAt: -1 })
    .limit(100)
    .lean();
  return docs.map(toRecord);
}

/** Revoke one session belonging to `userId`. Returns false if it was not theirs or did not exist. */
export async function revokeSession(userId: string, sessionId: string): Promise<boolean> {
  if (!Types.ObjectId.isValid(sessionId)) return false;
  const res = await Sessions().deleteOne({ _id: new Types.ObjectId(sessionId), userId: new Types.ObjectId(userId) });
  return res.deletedCount === 1;
}

export async function revokeSessionByToken(token: string): Promise<void> {
  await Sessions().deleteOne({ tokenHash: hashToken(token) });
}

/** Revoke all of a user's sessions, optionally keeping one (e.g. the current one). */
export async function revokeAllUserSessions(
  userId: string,
  options: { exceptSessionId?: string; session?: ClientSession } = {},
): Promise<number> {
  const filter: Record<string, unknown> = { userId: new Types.ObjectId(userId) };
  if (options.exceptSessionId) filter._id = { $ne: new Types.ObjectId(options.exceptSessionId) };
  const res = await Sessions().deleteMany(filter, { session: options.session });
  return res.deletedCount;
}
