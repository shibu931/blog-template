import { getRole, seedRbac, type Actor } from "@/modules/rbac";
import { createUser, type UserDTO } from "@/modules/users";

let counter = 0;

export const TEST_PASSWORD = "correct-horse-battery-staple";

/** Create a user with a system role. Requires `seedRbac()` (see `setupRbac`). */
export async function makeUser(
  roleKey = "user",
  overrides: Partial<{ email: string; username: string; name: string; password: string }> = {},
): Promise<UserDTO> {
  counter++;
  const username = overrides.username ?? `${roleKey.replace(/_/g, "")}${counter}x`;
  return createUser({
    email: overrides.email ?? `${username}@example.com`,
    username,
    name: overrides.name ?? `Test ${roleKey} ${counter}`,
    password: overrides.password ?? TEST_PASSWORD,
    roleKey,
  });
}

export async function actorFor(user: UserDTO): Promise<Actor> {
  const role = await getRole(user.roleKey);
  return {
    userId: user.id,
    roleKey: user.roleKey,
    rank: role?.rank ?? 0,
    permissions: role?.permissions ?? new Set(),
    authorId: user.authorId,
  };
}

export async function makeActor(roleKey: string): Promise<{ user: UserDTO; actor: Actor }> {
  const user = await makeUser(roleKey);
  return { user, actor: await actorFor(user) };
}

export async function setupRbac(): Promise<void> {
  await seedRbac();
}

export const testMeta = (ip = "ip-hash-1") => ({
  requestId: "test-request",
  ipHash: ip,
  ipPrefix: "203.0.113.0/24",
  userAgent: "Chrome on Windows",
});
