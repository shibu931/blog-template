import "server-only";
import { z } from "zod";
import { registerJob } from "@/server/jobs/registry";
import { publishDueScheduledPosts } from "./service";

declare module "@/server/jobs/registry" {
  interface JobPayloads {
    "posts.publishScheduled": { postId: string };
  }
}

/**
 * Settles a scheduled post once its time has come (status → published, author notified).
 * Readers already see the post from `live.publishedAt` on, whatever time this job runs
 * (the daily cron on Vercel Hobby); the job only records it. Idempotent.
 */
export function registerPostJobs(): void {
  registerJob({
    name: "posts.publishScheduled",
    schema: z.object({ postId: z.string().regex(/^[a-f0-9]{24}$/) }),
    handler: async ({ postId }) => {
      await publishDueScheduledPosts(new Date(), postId);
    },
  });
}
