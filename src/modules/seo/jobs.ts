import "server-only";
import { z } from "zod";
import { registerJob } from "@/server/jobs/registry";
import { runLinkCheck } from "./service";

declare module "@/server/jobs/registry" {
  interface JobPayloads {
    "seo.checkLinks": Record<string, never>;
  }
}

export function registerSeoJobs(): void {
  registerJob({
    name: "seo.checkLinks",
    schema: z.object({}),
    leaseMs: 5 * 60_000,
    maxAttempts: 2,
    handler: async () => {
      await runLinkCheck();
    },
  });
}
