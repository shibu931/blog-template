import "server-only";
import { Types, type ClientSession } from "mongoose";
import { recordAudit } from "@/modules/audit";
import { can, canGrantRole, getRole, outranks, SUPER_ADMIN_ROLE, type Actor } from "@/modules/rbac";
import { notifyUser } from "@/modules/notifications";
import { revokeAllUserSessions } from "@/modules/sessions";
import { hashPassword } from "@/server/crypto/password";
import { withTransaction } from "@/server/db/transaction";
import { type AppError, errors } from "@/server/errors";
import { Users, type UserStatus } from "./model";
import {
  changeRoleSchema,
  setEditorModeSchema,
  suspendUserSchema,
  updateProfileSchema,
  type EditorModePreference,
} from "./schemas";

/** What the application passes around about a user. Never includes the password hash. */
export interface UserDTO {
  id: string;
  email: string;
  username: string;
  name: string;
  roleKey: string;
  status: UserStatus;
  authorId: string | null;
  suspension: { reason: string; at: Date; until: Date | null } | null;
  createdAt: Date;
  lastLoginAt: Date | null;
}

type UserDoc = {
  _id: Types.ObjectId;
  email: string;
  username: string;
  name: string;
  roleKey: string;
  status: UserStatus;
  authorId?: Types.ObjectId | null;
  suspension?: { reason: string; at: Date; until?: Date | null } | null;
  createdAt?: Date;
  lastLoginAt?: Date | null;
};

export function toUserDTO(doc: UserDoc): UserDTO {
  return {
    id: doc._id.toString(),
    email: doc.email,
    username: doc.username,
    name: doc.name,
    roleKey: doc.roleKey,
    status: doc.status,
    authorId: doc.authorId?.toString() ?? null,
    suspension: doc.suspension
      ? { reason: doc.suspension.reason, at: doc.suspension.at, until: doc.suspension.until ?? null }
      : null,
    createdAt: doc.createdAt ?? new Date(0),
    lastLoginAt: doc.lastLoginAt ?? null,
  };
}

function duplicateKeyError(err: unknown): AppError | null {
  if (typeof err !== "object" || err === null || (err as { code?: unknown }).code !== 11000) return null;
  const pattern = (err as { keyPattern?: Record<string, unknown> }).keyPattern ?? {};
  if ("email" in pattern)
    return errors.validation("Check the highlighted fields.", {
      email: ["An account with this email already exists."],
    });
  if ("username" in pattern)
    return errors.validation("Check the highlighted fields.", { username: ["This username is taken."] });
  return errors.conflict("This already exists.");
}

export interface CreateUserInput {
  email: string;
  username: string;
  name: string;
  password: string;
  roleKey: string;
}

/**
 * Create a user. Inputs must already be validated (Zod schemas in ./schemas).
 * With an actor (admin-created account) the actor must be allowed to grant the role;
 * without one (self sign-up, CLI bootstrap) the caller decides the role.
 */
export async function createUser(
  input: CreateUserInput,
  options: { actor?: Actor | null; session?: ClientSession } = {},
): Promise<UserDTO> {
  const role = await getRole(input.roleKey);
  if (!role) throw errors.validation("Unknown role.", { roleKey: ["Unknown role."] });
  if (options.actor) {
    if (!can(options.actor, "user.manage")) throw errors.forbidden();
    if (!canGrantRole(options.actor, { rank: role.rank, permissions: [...role.permissions] })) {
      throw errors.forbidden("You cannot create users with this role.");
    }
  }
  const passwordHash = await hashPassword(input.password);
  try {
    const [doc] = await Users().create(
      [
        {
          email: input.email,
          username: input.username,
          name: input.name,
          passwordHash,
          roleKey: role.key,
          passwordChangedAt: new Date(),
        },
      ],
      { session: options.session },
    );
    return toUserDTO(doc!);
  } catch (err) {
    throw duplicateKeyError(err) ?? err;
  }
}

export async function getUserById(id: string): Promise<UserDTO | null> {
  if (!Types.ObjectId.isValid(id)) return null;
  const doc = await Users().findById(id).lean();
  return doc ? toUserDTO(doc) : null;
}

/** Internal: includes the password hash. Only for credential checks. */
export async function findUserWithPasswordByIdentifier(identifier: string) {
  const field = identifier.includes("@") ? "email" : "username";
  return Users()
    .findOne({ [field]: identifier })
    .select("+passwordHash")
    .lean();
}

export async function findUserWithPasswordById(id: string) {
  return Users().findById(id).select("+passwordHash").lean();
}

/** Internal: set a new password hash. Callers handle authorization, sessions and audit. */
export async function setPasswordHash(userId: string, passwordHash: string, session?: ClientSession): Promise<void> {
  await Users().updateOne({ _id: userId }, { $set: { passwordHash, passwordChangedAt: new Date() } }, { session });
}

export async function recordLogin(userId: string): Promise<void> {
  await Users().updateOne({ _id: userId }, { $set: { lastLoginAt: new Date() } });
}

/** Lift an expired timed suspension. Returns the updated user, or null if not applicable. */
export async function liftExpiredSuspension(userId: string, now = new Date()): Promise<UserDTO | null> {
  const doc = await Users().findOneAndUpdate(
    { _id: userId, status: "suspended", "suspension.until": { $ne: null, $lte: now } },
    { $set: { status: "active", suspension: null } },
    { returnDocument: "after", lean: true },
  );
  if (!doc) return null;
  await recordAudit({ actor: null, action: "user.suspension_expired", targetType: "user", targetId: userId });
  return toUserDTO(doc);
}

async function countActiveSuperAdmins(session?: ClientSession): Promise<number> {
  return Users()
    .countDocuments({ roleKey: SUPER_ADMIN_ROLE, status: "active" })
    .session(session ?? null);
}

/**
 * Load a target user and check the actor may manage them: holds `permission`, is not
 * acting on themselves, and outranks the target's role.
 */
async function loadManageableUser(actor: Actor, userId: string, permission: "user.manage" | "user.suspend") {
  if (!can(actor, permission)) throw errors.forbidden();
  if (actor.userId === userId) throw errors.forbidden("You cannot do this to your own account.");
  const target = await getUserById(userId);
  if (!target) throw errors.notFound("User not found.");
  const targetRole = await getRole(target.roleKey);
  // A user whose role no longer exists can be managed by anyone with the permission.
  if (targetRole && !outranks(actor, targetRole.rank)) throw errors.forbidden("You cannot manage this user.");
  return target;
}

export async function changeUserRole(actor: Actor, input: unknown): Promise<UserDTO> {
  const { userId, roleKey } = changeRoleSchema.parse(input);
  const target = await loadManageableUser(actor, userId, "user.manage");
  if (target.roleKey === roleKey) return target;

  const role = await getRole(roleKey);
  if (!role) throw errors.validation("Unknown role.", { roleKey: ["Unknown role."] });
  if (!canGrantRole(actor, { rank: role.rank, permissions: [...role.permissions] })) {
    throw errors.forbidden("You cannot grant this role.");
  }
  if (role.key === "admin" && !can(actor, "admin.manage"))
    throw errors.forbidden("Only a Super Admin can create administrators.");

  return withTransaction(async (session) => {
    if (target.roleKey === SUPER_ADMIN_ROLE && (await countActiveSuperAdmins(session)) <= 1) {
      throw errors.unprocessable("The last Super Admin cannot be demoted.");
    }
    const doc = await Users().findOneAndUpdate(
      { _id: userId, roleKey: target.roleKey },
      { $set: { roleKey: role.key } },
      { returnDocument: "after", lean: true, session },
    );
    if (!doc) throw errors.conflict();
    await recordAudit(
      {
        actor,
        action: "user.role_changed",
        targetType: "user",
        targetId: userId,
        changes: { roleKey: [target.roleKey, role.key] },
      },
      session,
    );
    await notifyUser(
      userId,
      {
        type: "account.role_changed",
        title: "Your role was changed",
        body: `You are now: ${role.name}.`,
        link: "/account",
        data: { from: target.roleKey, to: role.key },
      },
      session,
    );
    return toUserDTO(doc);
  });
}

export async function suspendUser(actor: Actor, input: unknown): Promise<UserDTO> {
  const { userId, reason, until } = suspendUserSchema.parse(input);
  if (until && until.getTime() <= Date.now())
    throw errors.validation("End date must be in the future.", { until: ["Must be in the future."] });
  const target = await loadManageableUser(actor, userId, "user.suspend");
  if (target.status === "suspended") return target;

  return withTransaction(async (session) => {
    if (target.roleKey === SUPER_ADMIN_ROLE && (await countActiveSuperAdmins(session)) <= 1) {
      throw errors.unprocessable("The last Super Admin cannot be suspended.");
    }
    const doc = await Users().findOneAndUpdate(
      { _id: userId },
      {
        $set: {
          status: "suspended",
          suspension: { reason, by: new Types.ObjectId(actor.userId), at: new Date(), until: until ?? null },
        },
      },
      { returnDocument: "after", lean: true, session },
    );
    if (!doc) throw errors.notFound("User not found.");
    const revoked = await revokeAllUserSessions(userId, { session });
    await recordAudit(
      {
        actor,
        action: "user.suspended",
        targetType: "user",
        targetId: userId,
        meta: { reason, until: until ?? null, sessionsRevoked: revoked },
      },
      session,
    );
    return toUserDTO(doc);
  });
}

export async function unsuspendUser(actor: Actor, userId: string): Promise<UserDTO> {
  const target = await loadManageableUser(actor, userId, "user.suspend");
  if (target.status === "active") return target;
  return withTransaction(async (session) => {
    const doc = await Users().findOneAndUpdate(
      { _id: userId },
      { $set: { status: "active", suspension: null } },
      { returnDocument: "after", lean: true, session },
    );
    if (!doc) throw errors.notFound("User not found.");
    await recordAudit({ actor, action: "user.unsuspended", targetType: "user", targetId: userId }, session);
    await notifyUser(
      userId,
      { type: "account.unsuspended", title: "Your account was reinstated", link: "/account" },
      session,
    );
    return toUserDTO(doc);
  });
}

export async function updateOwnProfile(actor: Actor, input: unknown): Promise<UserDTO> {
  const { name } = updateProfileSchema.parse(input);
  const doc = await Users().findOneAndUpdate(
    { _id: actor.userId },
    { $set: { name } },
    { returnDocument: "after", lean: true },
  );
  if (!doc) throw errors.notFound("User not found.");
  return toUserDTO(doc);
}

/** The user's own editor mode preference (defaults to simple). */
export async function getEditorMode(userId: string): Promise<EditorModePreference> {
  const doc = await Users()
    .findById(userId, { "preferences.editorMode": 1 })
    .lean<{ preferences?: { editorMode?: string } }>();
  return doc?.preferences?.editorMode === "advanced" ? "advanced" : "simple";
}

export async function setEditorMode(actor: Actor, input: unknown): Promise<EditorModePreference> {
  const { mode } = setEditorModeSchema.parse(input);
  const res = await Users().updateOne({ _id: actor.userId }, { $set: { "preferences.editorMode": mode } });
  if (res.matchedCount === 0) throw errors.notFound("User not found.");
  return mode;
}

/** Ensures `actor` may manage `userId` (for other modules, e.g. issuing reset links). */
export async function assertCanManageUser(actor: Actor, userId: string): Promise<UserDTO> {
  return loadManageableUser(actor, userId, "user.manage");
}

export async function countUsersWithRole(roleKey: string): Promise<number> {
  return Users().countDocuments({ roleKey });
}

/** Links a user to their author profile (authors module). Idempotent. */
export async function linkAuthorProfile(userId: string, authorId: string, session?: ClientSession): Promise<void> {
  await Users().updateOne({ _id: userId }, { $set: { authorId: new Types.ObjectId(authorId) } }, { session });
}

/**
 * Display names for attributing content (revision authors, editorial notes). Names are
 * shown publicly as bylines anyway; usernames, emails and other details are not returned.
 */
export async function getDisplayNames(ids: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids)].filter((id) => Types.ObjectId.isValid(id));
  if (unique.length === 0) return new Map();
  const docs = await Users()
    .find({ _id: { $in: unique } }, { name: 1 })
    .lean<{ _id: Types.ObjectId; name: string }[]>();
  return new Map(docs.map((d) => [d._id.toString(), d.name]));
}
