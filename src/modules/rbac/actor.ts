import type { Permission } from "./permissions";

/**
 * The authenticated principal performing an operation. Built from the session by the
 * auth module and passed explicitly into every service call (services never read
 * cookies themselves), which keeps them testable and usable from jobs and scripts.
 */
export interface Actor {
  userId: string;
  roleKey: string;
  rank: number;
  permissions: ReadonlySet<Permission>;
  /** Set once the user has an author profile (Phase 6). */
  authorId: string | null;
}

export const SUPER_ADMIN_ROLE = "super_admin";

export function can(actor: Actor | null | undefined, permission: Permission): boolean {
  return !!actor && actor.permissions.has(permission);
}

export function canAll(actor: Actor | null | undefined, permissions: readonly Permission[]): boolean {
  return !!actor && permissions.every((p) => actor.permissions.has(p));
}

export function isSuperAdmin(actor: Actor): boolean {
  return actor.roleKey === SUPER_ADMIN_ROLE;
}

/**
 * Whether `actor` may act on a user holding a role of `targetRank` (edit, suspend,
 * change role, issue reset links). Super Admins may manage anyone, including other
 * Super Admins (the last one is protected separately); everyone else only strictly lower ranks.
 */
export function outranks(actor: Actor, targetRank: number): boolean {
  return isSuperAdmin(actor) || actor.rank > targetRank;
}

/**
 * Whether `actor` may grant a role: they must outrank it (Super Admin excepted) and hold
 * every permission it contains, so nobody can grant more than they have.
 */
export function canGrantRole(actor: Actor, role: { rank: number; permissions: readonly Permission[] }): boolean {
  if (isSuperAdmin(actor)) return true;
  return actor.rank > role.rank && role.permissions.every((p) => actor.permissions.has(p));
}
