import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { enqueueJob } from "@/server/jobs/queue";
import { clearJobRegistryForTests, registerJob } from "@/server/jobs/registry";
import { resetDatabases } from "../support/db";

// `connection()` needs a Next.js request scope; outside Next it is a no-op for our purposes.
vi.mock("next/server", () => ({ connection: async () => {} }));

declare module "@/server/jobs/registry" {
  interface JobPayloads {
    "test.cron": Record<string, never>;
  }
}

const { GET, POST } = await import("@/app/api/cron/tick/route");

function request(auth?: string, method = "GET"): Request {
  return new Request("http://localhost:3000/api/cron/tick", {
    method,
    headers: auth ? { authorization: auth } : {},
  });
}

describe("/api/cron/tick", () => {
  beforeEach(async () => {
    await resetDatabases();
    clearJobRegistryForTests();
    registerJob({ name: "test.cron", schema: z.object({}), handler: async () => {} });
  });

  it("rejects requests without the cron secret", async () => {
    expect((await GET(request())).status).toBe(401);
    expect((await GET(request("Bearer wrong"))).status).toBe(401);
    expect((await POST(request(`Bearer ${process.env.CRON_SECRET}x`, "POST"))).status).toBe(401);
  });

  it("drains due jobs when authorized", async () => {
    await enqueueJob("test.cron", {});
    const res = await GET(request(`Bearer ${process.env.CRON_SECRET}`));
    expect(res.status).toBe(200);
    // The test job plus the daily link check that every tick queues when none ran in the last day.
    expect(await res.json()).toMatchObject({ processed: 2, done: 2 });
  });

  it("queues the daily link check only once while one has run recently", async () => {
    await GET(request(`Bearer ${process.env.CRON_SECRET}`));
    const second = await GET(request(`Bearer ${process.env.CRON_SECRET}`));
    expect(await second.json()).toMatchObject({ processed: 0 });
  });
});
