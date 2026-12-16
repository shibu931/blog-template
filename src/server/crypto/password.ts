import "server-only";
import { hash, verify } from "@node-rs/argon2";

// `Algorithm` is an ambient const enum (unusable with isolatedModules); 2 = Argon2id.
const ARGON2ID = 2;

/**
 * Argon2id with OWASP-recommended parameters (19 MiB memory, 2 iterations, 1 lane).
 * Parameters are embedded in the encoded hash, so they can be raised later; use
 * `needsRehash` after a successful login to upgrade stored hashes transparently.
 */
const OPTIONS = { algorithm: ARGON2ID, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

/** Upper bound guards against hashing very long inputs (CPU/memory DoS). */
export const MAX_PASSWORD_LENGTH = 128;

export async function hashPassword(password: string): Promise<string> {
  if (password.length > MAX_PASSWORD_LENGTH) throw new Error("Password too long");
  return hash(password, OPTIONS);
}

export async function verifyPassword(encodedHash: string, password: string): Promise<boolean> {
  if (password.length > MAX_PASSWORD_LENGTH) return false;
  try {
    return await verify(encodedHash, password);
  } catch {
    return false;
  }
}

export function needsRehash(encodedHash: string): boolean {
  return !encodedHash.startsWith(
    `$argon2id$v=19$m=${OPTIONS.memoryCost},t=${OPTIONS.timeCost},p=${OPTIONS.parallelism}$`,
  );
}

let dummyHash: Promise<string> | undefined;

/**
 * Verify against a fixed hash when the account does not exist, so "unknown user" and
 * "wrong password" take the same time (prevents account enumeration by timing).
 */
export async function verifyDummyPassword(password: string): Promise<false> {
  dummyHash ??= hashPassword("dummy-password-for-timing-equalization");
  await verifyPassword(await dummyHash, password);
  return false;
}
