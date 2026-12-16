import "server-only";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { env } from "@/env";

/** 256-bit random token, base64url (43 chars). Sent to the client; never stored in clear. */
export function generateToken(): string {
  return randomBytes(32).toString("base64url");
}

/**
 * SHA-256 of a high-entropy token, as stored in the database. A database leak therefore
 * does not yield usable session or reset tokens. (A plain hash is enough here because
 * tokens are random 256-bit values; passwords use Argon2id instead.)
 */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * Keyed hash for low-entropy identifiers we need to correlate but must not store in
 * clear (IP addresses, login identifiers). Keyed so they cannot be brute-forced offline
 * without AUTH_SECRET.
 */
export function hmacIdentifier(purpose: string, value: string): string {
  return createHmac("sha256", env().AUTH_SECRET).update(`${purpose}\u0000${value}`).digest("base64url").slice(0, 32);
}
