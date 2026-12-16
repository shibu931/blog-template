import "server-only";
import { type Types } from "mongoose";
import { env } from "@/env";
import { recordAudit } from "@/modules/audit";
import { can, DEFAULT_SIGNUP_ROLE, type Actor } from "@/modules/rbac";
import { createSession, revokeAllUserSessions, revokeSession, type SessionRecord } from "@/modules/sessions";
import { getSettings } from "@/modules/settings";
import {
  assertCanManageUser,
  changePasswordSchema,
  createUser,
  findUserWithPasswordById,
  findUserWithPasswordByIdentifier,
  liftExpiredSuspension,
  passwordNotPersonal,
  recordLogin,
  resetPasswordSchema,
  setPasswordHash,
  signInSchema,
  signUpSchema,
  type UserDTO,
  toUserDTO,
} from "@/modules/users";
import { hashPassword, needsRehash, verifyDummyPassword, verifyPassword } from "@/server/crypto/password";
import { generateToken, hashToken, hmacIdentifier } from "@/server/crypto/tokens";
import { withTransaction } from "@/server/db/transaction";
import { errors } from "@/server/errors";
import { logger } from "@/server/log/logger";
import { enforceRateLimit } from "@/server/rate-limit";
import { LoginAttempts, ResetTokens } from "./model";
import type { RequestMeta } from "./request-meta";

/**
 * Lockout policy. Failures are counted per identifier (whether or not the account exists,
 * so lockout does not reveal which accounts exist) and per IP, within a sliding window,
 * ignoring failures before the identifier's last successful sign-in.
 */
export const LOCKOUT = {
  windowMs: 15 * 60_000,
  maxFailuresPerIdentifier: 8,
  maxFailuresPerIp: 40,
} as const;

export const RESET_TOKEN_TTL_MS = 30 * 60_000;

const BAD_CREDENTIALS = "Incorrect email/username or password.";

export interface AuthResult {
  user: UserDTO;
  token: string;
  session: SessionRecord;
}

async function recordAttempt(
  identifierHash: string,
  meta: RequestMeta,
  success: boolean,
  reason: "ok" | "bad_credentials" | "suspended" | "locked",
  userId: Types.ObjectId | null = null,
): Promise<void> {
  await LoginAttempts().create({ identifierHash, ipHash: meta.ipHash, success, reason, userId });
}

async function assertNotLockedOut(identifierHash: string, meta: RequestMeta, now: number): Promise<void> {
  const windowStart = new Date(now - LOCKOUT.windowMs);
  const lastSuccess = await LoginAttempts()
    .findOne({ identifierHash, success: true, at: { $gte: windowStart } })
    .sort({ at: -1 })
    .select({ at: 1 })
    .lean();
  const since = lastSuccess ? lastSuccess.at : windowStart;

  const [identifierFailures, ipFailures] = await Promise.all([
    LoginAttempts().countDocuments({ identifierHash, success: false, at: { $gt: since } }),
    meta.ipHash
      ? LoginAttempts().countDocuments({ ipHash: meta.ipHash, success: false, at: { $gte: windowStart } })
      : Promise.resolve(0),
  ]);

  if (identifierFailures >= LOCKOUT.maxFailuresPerIdentifier || ipFailures >= LOCKOUT.maxFailuresPerIp) {
    if (identifierFailures === LOCKOUT.maxFailuresPerIdentifier || ipFailures === LOCKOUT.maxFailuresPerIp) {
      logger.warn({ identifierHash, ipHash: meta.ipHash, identifierFailures, ipFailures }, "sign-in lockout triggered");
    }
    await recordAttempt(identifierHash, meta, false, "locked");
    const minutes = Math.ceil(LOCKOUT.windowMs / 60_000);
    throw errors.rateLimited(
      LOCKOUT.windowMs / 1000,
      `Too many failed sign-in attempts. Try again in ${minutes} minutes.`,
    );
  }
}

export async function signUp(rawInput: unknown, meta: RequestMeta): Promise<AuthResult> {
  const { registrationOpen } = await getSettings("auth");
  if (!registrationOpen) throw errors.forbidden("Registration is currently closed.");

  // Cheap checks before hashing a password.
  await enforceRateLimit(`signup:ip:${meta.ipHash ?? "unknown"}`, { limit: 5, windowMs: 60 * 60_000 });
  const input = signUpSchema.parse(rawInput);

  return withTransaction(async (txn) => {
    const user = await createUser({ ...input, roleKey: DEFAULT_SIGNUP_ROLE }, { session: txn });
    const { token, record } = await createSession(user.id, { ipPrefix: meta.ipPrefix, userAgent: meta.userAgent }, txn);
    await recordAudit(
      {
        actor: null,
        action: "auth.signed_up",
        targetType: "user",
        targetId: user.id,
        ipHash: meta.ipHash,
        requestId: meta.requestId,
      },
      txn,
    );
    return { user, token, session: record };
  });
}

export async function signIn(rawInput: unknown, meta: RequestMeta, now = Date.now()): Promise<AuthResult> {
  const { identifier, password } = signInSchema.parse(rawInput);
  const identifierHash = hmacIdentifier("login", identifier);

  await assertNotLockedOut(identifierHash, meta, now);

  const doc = await findUserWithPasswordByIdentifier(identifier);
  const valid = doc ? await verifyPassword(doc.passwordHash, password) : await verifyDummyPassword(password);

  if (!doc || !valid) {
    await recordAttempt(identifierHash, meta, false, "bad_credentials", doc?._id ?? null);
    throw errors.unauthenticated(BAD_CREDENTIALS);
  }

  let user = toUserDTO(doc);
  if (user.status === "suspended") {
    user = (await liftExpiredSuspension(user.id)) ?? user;
    if (user.status === "suspended") {
      await recordAttempt(identifierHash, meta, false, "suspended", doc._id);
      throw errors.forbidden("This account is suspended.");
    }
  }

  if (needsRehash(doc.passwordHash)) {
    await setPasswordHash(user.id, await hashPassword(password));
  }

  const { token, record } = await createSession(user.id, { ipPrefix: meta.ipPrefix, userAgent: meta.userAgent });
  await Promise.all([
    recordAttempt(identifierHash, meta, true, "ok", doc._id),
    recordLogin(user.id),
    recordAudit({
      actor: null,
      action: "auth.signed_in",
      targetType: "user",
      targetId: user.id,
      ipHash: meta.ipHash,
      requestId: meta.requestId,
    }),
  ]);
  return { user, token, session: record };
}

/** Change one's own password; signs out every other session. */
export async function changePassword(
  actor: Actor,
  currentSessionId: string,
  rawInput: unknown,
  meta: RequestMeta,
): Promise<void> {
  await enforceRateLimit(`change-password:user:${actor.userId}`, { limit: 10, windowMs: 60 * 60_000 });
  const { currentPassword, newPassword } = changePasswordSchema.parse(rawInput);
  const doc = await findUserWithPasswordById(actor.userId);
  if (!doc) throw errors.unauthenticated();
  if (!(await verifyPassword(doc.passwordHash, currentPassword))) {
    throw errors.validation("Check the highlighted fields.", { currentPassword: ["Current password is incorrect."] });
  }
  if (!passwordNotPersonal(newPassword, [doc.username, doc.email.split("@")[0] ?? ""])) {
    throw errors.validation("Check the highlighted fields.", {
      newPassword: ["Password must not contain your username or email."],
    });
  }
  const passwordHash = await hashPassword(newPassword);
  await withTransaction(async (txn) => {
    await setPasswordHash(actor.userId, passwordHash, txn);
    const revoked = await revokeAllUserSessions(actor.userId, { exceptSessionId: currentSessionId, session: txn });
    await recordAudit(
      {
        actor,
        action: "auth.password_changed",
        targetType: "user",
        targetId: actor.userId,
        meta: { sessionsRevoked: revoked },
        ipHash: meta.ipHash,
        requestId: meta.requestId,
      },
      txn,
    );
  });
}

/**
 * Admin-issued, single-use reset link (D2). Replaces any earlier unused link for the user.
 * The URL is shown to the admin once, to hand over out of band; only its hash is stored.
 */
export async function issuePasswordResetLink(
  actor: Actor,
  userId: string,
  meta: RequestMeta,
): Promise<{ url: string; expiresAt: Date }> {
  await assertCanManageUser(actor, userId);
  const token = generateToken();
  const expiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MS);
  await withTransaction(async (txn) => {
    await ResetTokens().deleteMany({ userId, purpose: "password_reset", usedAt: null }, { session: txn });
    await ResetTokens().create([{ userId, tokenHash: hashToken(token), issuedBy: actor.userId, expiresAt }], {
      session: txn,
    });
    await recordAudit(
      {
        actor,
        action: "auth.reset_link_issued",
        targetType: "user",
        targetId: userId,
        ipHash: meta.ipHash,
        requestId: meta.requestId,
      },
      txn,
    );
  });
  return { url: `${env().APP_URL}/reset-password?token=${token}`, expiresAt };
}

/** System variant for the CLI (no actor): used by the Super Admin recovery script. */
export async function issuePasswordResetLinkAsSystem(userId: string): Promise<{ url: string; expiresAt: Date }> {
  const token = generateToken();
  const expiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MS);
  await withTransaction(async (txn) => {
    await ResetTokens().deleteMany({ userId, purpose: "password_reset", usedAt: null }, { session: txn });
    await ResetTokens().create([{ userId, tokenHash: hashToken(token), issuedBy: null, expiresAt }], { session: txn });
    await recordAudit(
      { actor: null, action: "auth.reset_link_issued", targetType: "user", targetId: userId, meta: { via: "cli" } },
      txn,
    );
  });
  return { url: `${env().APP_URL}/reset-password?token=${token}`, expiresAt };
}

/** Whether a reset token is currently usable (for showing an early "expired" message). */
export async function isResetTokenUsable(token: string): Promise<boolean> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return false;
  const count = await ResetTokens().countDocuments({
    tokenHash: hashToken(token),
    usedAt: null,
    expiresAt: { $gt: new Date() },
  });
  return count === 1;
}

/** Consume a reset link: sets the password and signs the user out everywhere. */
export async function resetPasswordWithToken(rawInput: unknown, meta: RequestMeta): Promise<void> {
  await enforceRateLimit(`reset-password:ip:${meta.ipHash ?? "unknown"}`, { limit: 10, windowMs: 15 * 60_000 });
  const { token, newPassword } = resetPasswordSchema.parse(rawInput);
  const tokenHash = hashToken(token);

  const pending = await ResetTokens()
    .findOne({ tokenHash, usedAt: null, expiresAt: { $gt: new Date() } })
    .lean();
  if (!pending)
    throw errors.validation("This reset link is invalid or has expired.", { token: ["Invalid or expired link."] });
  const user = await findUserWithPasswordById(pending.userId.toString());
  if (!user)
    throw errors.validation("This reset link is invalid or has expired.", { token: ["Invalid or expired link."] });
  if (!passwordNotPersonal(newPassword, [user.username, user.email.split("@")[0] ?? ""])) {
    throw errors.validation("Check the highlighted fields.", {
      newPassword: ["Password must not contain your username or email."],
    });
  }
  const passwordHash = await hashPassword(newPassword);

  await withTransaction(async (txn) => {
    // Atomic consume: only one concurrent request can use the token.
    const consumed = await ResetTokens().findOneAndUpdate(
      { _id: pending._id, usedAt: null, expiresAt: { $gt: new Date() } },
      { $set: { usedAt: new Date() } },
      { session: txn },
    );
    if (!consumed)
      throw errors.validation("This reset link is invalid or has expired.", { token: ["Invalid or expired link."] });
    const userId = pending.userId.toString();
    await setPasswordHash(userId, passwordHash, txn);
    const revoked = await revokeAllUserSessions(userId, { session: txn });
    await recordAudit(
      {
        actor: null,
        action: "auth.password_reset",
        targetType: "user",
        targetId: userId,
        meta: { sessionsRevoked: revoked },
        ipHash: meta.ipHash,
        requestId: meta.requestId,
      },
      txn,
    );
  });
}

export async function revokeOwnSession(actor: Actor, sessionId: string): Promise<void> {
  const ok = await revokeSession(actor.userId, sessionId);
  if (!ok) throw errors.notFound("Session not found.");
  await recordAudit({ actor, action: "auth.session_revoked", targetType: "session", targetId: sessionId });
}

export async function signOutOtherSessions(actor: Actor, currentSessionId: string): Promise<number> {
  const count = await revokeAllUserSessions(actor.userId, { exceptSessionId: currentSessionId });
  await recordAudit({
    actor,
    action: "auth.other_sessions_revoked",
    targetType: "user",
    targetId: actor.userId,
    meta: { count },
  });
  return count;
}

/** Admin: sign a user out everywhere (e.g. compromised account). */
export async function revokeUserSessions(actor: Actor, userId: string): Promise<number> {
  if (!can(actor, "user.manage")) throw errors.forbidden();
  await assertCanManageUser(actor, userId);
  const count = await revokeAllUserSessions(userId);
  await recordAudit({
    actor,
    action: "auth.user_sessions_revoked",
    targetType: "user",
    targetId: userId,
    meta: { count },
  });
  return count;
}
