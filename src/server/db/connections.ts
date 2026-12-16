import "server-only";
import mongoose, { type Connection } from "mongoose";
import { attachDatabasePool } from "@vercel/functions";
import { env } from "@/env";
import { logger } from "@/server/log/logger";

/**
 * MongoDB connections.
 *
 * Two logical databases (see ARCHITECTURE.md §1.1):
 *   - content:   users, posts, settings, jobs, … (transactions live here)
 *   - analytics: high-volume events, sessions, aggregates
 *
 * Connections are created lazily on first use and cached on globalThis so that
 * dev HMR and warm serverless invocations reuse them. Mongoose buffers commands
 * until the connection is open, so callers never await the connection explicitly.
 *
 * On Vercel, `attachDatabasePool` lets the platform release idle pooled sockets
 * before a function instance is suspended (avoids leaked Atlas connections).
 */
export type DbName = "content" | "analytics";

type Registry = Partial<Record<DbName, Connection>>;
const g = globalThis as unknown as { __mongo?: Registry; __mongoConfigured?: boolean };
const registry: Registry = (g.__mongo ??= {});

function configureMongooseOnce(): void {
  if (g.__mongoConfigured) return;
  g.__mongoConfigured = true;
  // Reject unknown fields in query filters instead of silently ignoring them.
  mongoose.set("strictQuery", true);
  // Index builds are an explicit deploy step in production (`npm run db:sync-indexes`).
  mongoose.set("autoIndex", env().NODE_ENV !== "production");
  // Fail fast instead of buffering forever when the cluster is unreachable.
  mongoose.set("bufferTimeoutMS", 10_000);
}

function create(name: DbName): Connection {
  configureMongooseOnce();
  const e = env();
  const uri = name === "content" ? e.MONGODB_URI : (e.ANALYTICS_MONGODB_URI ?? e.MONGODB_URI);
  const dbName = name === "content" ? e.MONGODB_DB : e.ANALYTICS_MONGODB_DB;

  const conn = mongoose.createConnection(uri, {
    dbName,
    maxPoolSize: e.MONGODB_MAX_POOL_SIZE,
    minPoolSize: 0,
    maxIdleTimeMS: 30_000,
    serverSelectionTimeoutMS: 10_000,
    appName: `blog-cms-${name}`,
  });

  conn.on("connected", () => logger.info({ db: name }, "mongodb connected"));
  conn.on("disconnected", () => logger.warn({ db: name }, "mongodb disconnected"));
  conn.on("error", (err: unknown) => logger.error({ db: name, err }, "mongodb connection error"));

  if (process.env.VERCEL) {
    attachDatabasePool(conn.getClient());
  }
  return conn;
}

export function getConnection(name: DbName): Connection {
  return (registry[name] ??= create(name));
}

export const contentDb = (): Connection => getConnection("content");
export const analyticsDb = (): Connection => getConnection("analytics");

/** Ping a database; used by the health check. */
export async function pingDb(name: DbName): Promise<boolean> {
  try {
    const conn = getConnection(name);
    await conn.asPromise();
    await conn.db!.admin().ping();
    return true;
  } catch (err) {
    logger.error({ db: name, err }, "mongodb ping failed");
    return false;
  }
}

/** Close all connections (tests and scripts only). */
export async function closeAllConnections(): Promise<void> {
  await Promise.all(Object.values(registry).map((c) => c?.close()));
  for (const key of Object.keys(registry) as DbName[]) delete registry[key];
}
