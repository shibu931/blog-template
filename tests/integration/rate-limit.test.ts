import { beforeEach, describe, expect, it } from "vitest";
import { isAppError } from "@/server/errors";
import { checkRateLimit, createMemoryStore, enforceRateLimit, mongoStore, RateLimits } from "@/server/rate-limit";
import { resetDatabases } from "../support/db";

const rule = { limit: 3, windowMs: 60_000 };

describe.each([
  ["mongo", () => mongoStore],
  ["memory", () => createMemoryStore()],
])("rate limit (%s store)", (_name, makeStore) => {
  beforeEach(async () => {
    await resetDatabases();
  });

  it("allows up to the limit within a window, then blocks", async () => {
    const store = makeStore();
    const now = 1_700_000_010_000;
    const results = [];
    for (let i = 0; i < 4; i++) results.push(await checkRateLimit("login:ip:1.2.3", rule, store, now));
    expect(results.map((r) => r.allowed)).toEqual([true, true, true, false]);
    expect(results.map((r) => r.remaining)).toEqual([2, 1, 0, 0]);
    expect(results[3]!.retryAfter).toBeGreaterThan(0);
  });

  it("resets in the next window and isolates keys", async () => {
    const store = makeStore();
    const now = 1_700_000_010_000;
    for (let i = 0; i < 3; i++) await checkRateLimit("k", rule, store, now);
    expect((await checkRateLimit("k", rule, store, now)).allowed).toBe(false);
    expect((await checkRateLimit("other", rule, store, now)).allowed).toBe(true);
    expect((await checkRateLimit("k", rule, store, now + rule.windowMs)).allowed).toBe(true);
  });

  it("counts correctly under concurrent hits", async () => {
    const store = makeStore();
    const now = 1_700_000_010_000;
    const results = await Promise.all(Array.from({ length: 10 }, () => checkRateLimit("burst", rule, store, now)));
    expect(results.filter((r) => r.allowed)).toHaveLength(3);
  });

  it("enforceRateLimit throws RATE_LIMITED", async () => {
    const store = makeStore();
    for (let i = 0; i < 3; i++) await enforceRateLimit("e", rule, store);
    const err = await enforceRateLimit("e", rule, store).catch((e: unknown) => e);
    expect(isAppError(err) && err.code === "RATE_LIMITED").toBe(true);
  });
});

it("mongo store sets a TTL expiry on window documents", async () => {
  await resetDatabases();
  await checkRateLimit("ttl", rule, mongoStore, 1_700_000_010_000);
  const doc = await RateLimits().findOne().lean();
  expect(doc?.expiresAt.getTime()).toBe(Math.floor(1_700_000_010_000 / 60_000) * 60_000 + 60_000);
  const indexes = await RateLimits().collection.indexes();
  expect(indexes.some((i) => i.expireAfterSeconds === 0)).toBe(true);
});
