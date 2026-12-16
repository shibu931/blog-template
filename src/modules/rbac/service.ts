import "server-only";
import { Permissions, Roles } from "./model";
import { PERMISSIONS, isPermission, type Permission } from "./permissions";
import { SYSTEM_ROLES } from "./system-roles";

export interface ResolvedRole {
  key: string;
  name: string;
  rank: number;
  permissions: ReadonlySet<Permission>;
}

/**
 * Role cache (per server instance).
 *
 * Roles are read on every authenticated request, so they are cached in memory for a
 * short TTL. A role change takes effect immediately on the instance that made it and
 * within ROLE_CACHE_TTL_MS everywhere else. Permission *removal* therefore has up to
 * that delay on other instances; suspensions do not, because they delete sessions.
 */
const ROLE_CACHE_TTL_MS = 30_000;
const g = globalThis as unknown as { __roleCache?: Map<string, { role: ResolvedRole | null; at: number }> };
const cache: Map<string, { role: ResolvedRole | null; at: number }> = (g.__roleCache ??= new Map());

export function invalidateRoleCache(key?: string): void {
  if (key) cache.delete(key);
  else cache.clear();
}

/** Resolve a role by key; null if it does not exist (callers fail closed). */
export async function getRole(key: string): Promise<ResolvedRole | null> {
  const hit = cache.get(key);
  if (hit && performance.now() - hit.at < ROLE_CACHE_TTL_MS) return hit.role;

  const doc = await Roles().findOne({ key }).lean();
  const role: ResolvedRole | null = doc
    ? {
        key: doc.key,
        name: doc.name,
        rank: doc.rank,
        // Ignore anything not in the current catalog (e.g. a permission removed from code).
        permissions: new Set(doc.permissions.filter(isPermission)),
      }
    : null;
  cache.set(key, { role, at: performance.now() });
  return role;
}

export async function listRoles() {
  return Roles().find().sort({ rank: -1 }).lean();
}

/**
 * Idempotent seed: upsert system roles and mirror the permission catalog.
 * System roles are reset to their code definition (name/description stay editable
 * later through a dedicated flow, not by drift).
 */
export async function seedRbac(): Promise<{ roles: number; permissions: number }> {
  for (const def of Object.values(SYSTEM_ROLES)) {
    await Roles().updateOne(
      { key: def.key },
      {
        $set: { rank: def.rank, permissions: def.permissions, isSystem: true },
        $setOnInsert: { name: def.name, description: def.description },
      },
      { upsert: true },
    );
  }
  const entries = Object.entries(PERMISSIONS);
  await Permissions().bulkWrite(
    entries.map(([id, meta]) => ({
      replaceOne: { filter: { _id: id }, replacement: { _id: id, ...meta }, upsert: true },
    })),
  );
  await Permissions().deleteMany({ _id: { $nin: entries.map(([id]) => id) } });
  invalidateRoleCache();
  return { roles: Object.keys(SYSTEM_ROLES).length, permissions: entries.length };
}
