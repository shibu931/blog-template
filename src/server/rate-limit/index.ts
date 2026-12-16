import "server-only";
import { Schema } from "mongoose";
import { env } from "@/env";
import { defineModel } from "@/server/db/model";
import { errors } from "@/server/errors";

/**
 * Fixed-window rate limiting (ARCHITECTURE.md §16.3: no Redis).
 *
 * - `mongo` store: one document per (key, window), atomic upsert + $inc, removed by a
 *   TTL index. Correct across serverless instances. Default.
 * - `memory` store: per-process map. Tests and local development only; on Vercel each
 *   instance would count separately.
 *
 * Keys must not contain raw personal data: hash or truncate IPs/emails before building them.
 */
export interface RateLimitRule {
  /** Max requests per window. */
  limit: number;
  windowMs: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: Date;
  /** Seconds until the window resets (for Retry-After). */
  retryAfter: number;
}

export interface RateLimitStore {
  hit(key: string, windowStart: number, windowMs: number): Promise<number>;
}

// ---------- mongo store ----------

const rateLimitSchema = new Schema(
  {
    _id: { type: String, required: true },
    count: { type: Number, required: true, default: 0 },
    expiresAt: { type: Date, required: true },
  },
  { collection: "rateLimits", versionKey: false },
);
rateLimitSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const RateLimits = defineModel("content", "RateLimit", rateLimitSchema, "rateLimits");

export const mongoStore: RateLimitStore = {
  async hit(key, windowStart, windowMs) {
    const doc = await RateLimits().findOneAndUpdate(
      { _id: `${key}:${windowStart}` },
      { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date(windowStart + windowMs) } },
      { upsert: true, returnDocument: "after", lean: true },
    );
    return doc?.count ?? 1;
  },
};

// ---------- memory store ----------

export function createMemoryStore(): RateLimitStore {
  const counts = new Map<string, { count: number; expiresAt: number }>();
  return {
    async hit(key, windowStart, windowMs) {
      const id = `${key}:${windowStart}`;
      const now = Date.now();
      if (counts.size > 10_000) {
        for (const [k, v] of counts) if (v.expiresAt <= now) counts.delete(k);
      }
      const entry = counts.get(id) ?? { count: 0, expiresAt: windowStart + windowMs };
      entry.count++;
      counts.set(id, entry);
      return entry.count;
    },
  };
}

const g = globalThis as unknown as { __memoryRateLimitStore?: RateLimitStore };

function defaultStore(): RateLimitStore {
  if (env().RATE_LIMIT_STORE === "memory") return (g.__memoryRateLimitStore ??= createMemoryStore());
  return mongoStore;
}

// ---------- API ----------

export async function checkRateLimit(
  key: string,
  rule: RateLimitRule,
  store: RateLimitStore = defaultStore(),
  now = Date.now(),
): Promise<RateLimitResult> {
  const windowStart = Math.floor(now / rule.windowMs) * rule.windowMs;
  const count = await store.hit(key, windowStart, rule.windowMs);
  const resetAt = new Date(windowStart + rule.windowMs);
  return {
    allowed: count <= rule.limit,
    remaining: Math.max(0, rule.limit - count),
    resetAt,
    retryAfter: Math.max(1, Math.ceil((resetAt.getTime() - now) / 1000)),
  };
}

/** Throws AppError RATE_LIMITED when the limit is exceeded. */
export async function enforceRateLimit(key: string, rule: RateLimitRule, store?: RateLimitStore): Promise<void> {
  const result = await checkRateLimit(key, rule, store);
  if (!result.allowed) throw errors.rateLimited(result.retryAfter);
}

/** Test helper: clear the per-process memory store. */
export function resetMemoryRateLimitStoreForTests(): void {
  g.__memoryRateLimitStore = createMemoryStore();
}
