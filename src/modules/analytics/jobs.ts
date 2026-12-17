import "server-only";
import { z } from "zod";
import { registerJob } from "@/server/jobs/registry";
import { rollupRecentDays } from "./rollup";

declare module "@/server/jobs/registry" {
  interface JobPayloads {
    "analytics.rollup": Record<string, never>;
  }
}

export function registerAnalyticsJobs(): void {
  registerJob({
    name: "analytics.rollup",
    schema: z.object({}),
    leaseMs: 120_000,
    handler: async () => {
      await rollupRecentDays();
    },
  });
}
