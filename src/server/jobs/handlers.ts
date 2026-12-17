import "server-only";
import { registerAnalyticsJobs } from "@/modules/analytics";
import { registerModerationJobs } from "@/modules/moderation";
import { registerPostJobs } from "@/modules/posts";
import { registerSeoJobs } from "@/modules/seo";

/**
 * Single registration point for all job handlers.
 *
 * Each module that owns background work exports a `registerJobs()` from its `jobs.ts`;
 * add a call here when the module is implemented (posts: scheduled publishing in
 * Phase 4, analytics roll-ups in Phase 9, content analysis in Phase 10, …).
 * Registration is idempotent.
 */
let registered = false;

export function registerAllJobs(): void {
  if (registered) return;
  registered = true;
  registerPostJobs();
  registerAnalyticsJobs();
  registerModerationJobs();
  registerSeoJobs();
}
