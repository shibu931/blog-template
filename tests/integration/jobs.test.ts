import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { Jobs } from "@/server/jobs/model";
import { backoffMs, drainJobs, enqueueJob } from "@/server/jobs/queue";
import { clearJobRegistryForTests, registerJob } from "@/server/jobs/registry";
import { resetDatabases } from "../support/db";

declare module "@/server/jobs/registry" {
  interface JobPayloads {
    "test.ok": { value: number };
    "test.flaky": { value: number };
    "test.slow": { value: number };
  }
}

describe("job queue", () => {
  const handled: number[] = [];

  beforeEach(async () => {
    await resetDatabases();
    handled.length = 0;
    clearJobRegistryForTests();
    registerJob({
      name: "test.ok",
      schema: z.object({ value: z.number() }),
      handler: async ({ value }) => {
        handled.push(value);
      },
    });
  });

  it("runs due jobs once and marks them done", async () => {
    await enqueueJob("test.ok", { value: 1 });
    await enqueueJob("test.ok", { value: 2 });
    const result = await drainJobs();
    expect(result).toMatchObject({ processed: 2, done: 2, retried: 0, dead: 0 });
    expect(handled.sort()).toEqual([1, 2]);
    expect(await Jobs().countDocuments({ status: "done" })).toBe(2);
    // Draining again does nothing.
    expect((await drainJobs()).processed).toBe(0);
  });

  it("does not run jobs scheduled in the future", async () => {
    await enqueueJob("test.ok", { value: 1 }, { runAt: new Date(Date.now() + 60_000) });
    expect((await drainJobs()).processed).toBe(0);
    expect(handled).toEqual([]);
  });

  it("validates payloads at enqueue time", async () => {
    await expect(enqueueJob("test.ok", { value: "nope" } as unknown as { value: number })).rejects.toThrow();
    expect(await Jobs().countDocuments()).toBe(0);
  });

  it("deduplicates active jobs by key", async () => {
    const a = await enqueueJob("test.ok", { value: 1 }, { dedupeKey: "k1" });
    const b = await enqueueJob("test.ok", { value: 1 }, { dedupeKey: "k1" });
    expect(b).toEqual({ id: a.id, deduplicated: true });
    await drainJobs();
    // After completion the key is free again.
    const c = await enqueueJob("test.ok", { value: 1 }, { dedupeKey: "k1" });
    expect(c.deduplicated).toBe(false);
    expect(c.id).not.toBe(a.id);
  });

  it("retries with backoff, then marks dead after maxAttempts", async () => {
    let calls = 0;
    registerJob({
      name: "test.flaky",
      schema: z.object({ value: z.number() }),
      maxAttempts: 2,
      handler: async () => {
        calls++;
        throw new Error("upstream unavailable");
      },
    });
    const { id } = await enqueueJob("test.flaky", { value: 1 });

    expect(await drainJobs()).toMatchObject({ processed: 1, retried: 1 });
    let job = await Jobs().findById(id).lean();
    expect(job).toMatchObject({ status: "queued", attempts: 1, lastError: "upstream unavailable" });
    expect(job!.runAt.getTime()).toBeGreaterThan(Date.now() + 20_000);

    // Make it due again and drain.
    await Jobs().updateOne({ _id: id }, { $set: { runAt: new Date() } });
    expect(await drainJobs()).toMatchObject({ processed: 1, dead: 1 });
    job = await Jobs().findById(id).lean();
    expect(job).toMatchObject({ status: "dead", attempts: 2 });
    expect(job!.finishedAt).toBeInstanceOf(Date);
    expect(calls).toBe(2);
  });

  it("recovers jobs whose lease expired", async () => {
    const { id } = await enqueueJob("test.ok", { value: 7 });
    // Simulate a crashed invocation that claimed the job.
    await Jobs().updateOne(
      { _id: id },
      { $set: { status: "running", lockedBy: "dead-worker", lockedUntil: new Date(Date.now() - 1000), attempts: 1 } },
    );
    expect((await drainJobs()).done).toBe(1);
    expect(handled).toEqual([7]);
    expect(await Jobs().findById(id).lean()).toMatchObject({ status: "done", attempts: 2 });
  });

  it("does not steal jobs with a live lease", async () => {
    const { id } = await enqueueJob("test.ok", { value: 7 });
    await Jobs().updateOne(
      { _id: id },
      { $set: { status: "running", lockedBy: "other", lockedUntil: new Date(Date.now() + 60_000) } },
    );
    expect((await drainJobs()).processed).toBe(0);
  });

  it("marks jobs without a registered handler as dead", async () => {
    await Jobs().create({ name: "removed.job", payload: {} });
    expect((await drainJobs()).dead).toBe(1);
  });

  it("stops when the time budget is spent", async () => {
    registerJob({
      name: "test.slow",
      schema: z.object({ value: z.number() }),
      handler: async () => {
        await new Promise((r) => setTimeout(r, 60));
      },
    });
    for (let i = 0; i < 5; i++) await enqueueJob("test.slow", { value: i });
    const result = await drainJobs({ budgetMs: 100 });
    expect(result.budgetExhausted).toBe(true);
    expect(result.processed).toBeLessThan(5);
  });

  it("never runs the same job twice under concurrent drains", async () => {
    const spy = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    registerJob({ name: "test.slow", schema: z.object({ value: z.number() }), handler: spy });
    for (let i = 0; i < 10; i++) await enqueueJob("test.slow", { value: i });
    const results = await Promise.all([drainJobs(), drainJobs(), drainJobs()]);
    expect(results.reduce((n, r) => n + r.processed, 0)).toBe(10);
    expect(spy).toHaveBeenCalledTimes(10);
  });

  it("computes capped exponential backoff", () => {
    expect(backoffMs(1)).toBe(30_000);
    expect(backoffMs(2)).toBe(60_000);
    expect(backoffMs(20)).toBe(60 * 60_000);
  });
});
