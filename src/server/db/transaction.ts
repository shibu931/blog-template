import "server-only";
import type { ClientSession } from "mongoose";
import { contentDb } from "./connections";

/**
 * Run `fn` inside a content-database transaction.
 *
 * Uses Mongoose's `connection.transaction`, which retries on transient transaction
 * errors and unknown commit results, and resets document state on abort. `fn` may
 * therefore run more than once: keep it free of non-database side effects (emails,
 * HTTP calls). Schedule those after commit with `after()` or the job queue.
 *
 * Requires a replica set (Atlas always is; tests use MongoMemoryReplSet).
 * Pass `session` to every operation inside: `Model.create([doc], { session })`.
 */
export async function withTransaction<T>(fn: (session: ClientSession) => Promise<T>): Promise<T> {
  const conn = contentDb();
  await conn.asPromise();
  let result: T | undefined;
  await conn.transaction(async (session) => {
    result = await fn(session);
  });
  return result as T;
}
