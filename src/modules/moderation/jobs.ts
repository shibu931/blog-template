import "server-only";
import { z } from "zod";
import { registerJob } from "@/server/jobs/registry";
import { analyzePost } from "./service";

declare module "@/server/jobs/registry" {
  interface JobPayloads {
    "moderation.analyzePost": { postId: string };
  }
}

/** Content analysis runs off the request path; it is idempotent and never changes the post. */
export function registerModerationJobs(): void {
  registerJob({
    name: "moderation.analyzePost",
    schema: z.object({ postId: z.string().regex(/^[a-f0-9]{24}$/) }),
    leaseMs: 60_000,
    handler: async ({ postId }) => {
      await analyzePost(postId);
    },
  });
}
