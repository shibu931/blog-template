import { connection } from "next/server";
import { env } from "@/env";
import { rollupRecentDays } from "@/modules/analytics";
import { publishDueScheduledPosts } from "@/modules/posts";
import { enqueueDailyLinkCheck } from "@/modules/seo";
import { errors, isExpectedError, toHttpResponse } from "@/server/errors";
import { getRequestId, hasBearerSecret } from "@/server/http";
import { registerAllJobs } from "@/server/jobs/handlers";
import { drainJobs } from "@/server/jobs/queue";
import { requestLogger } from "@/server/log/logger";

/**
 * Drains due background jobs within a time budget.
 *
 * Triggered by Vercel Cron (GET, daily on Hobby — see vercel.json) and optionally by an
 * external pinger (cron-job.org / GitHub Actions) every few minutes. Both must send
 * `Authorization: Bearer $CRON_SECRET`.
 */
export const maxDuration = 60;

async function handle(request: Request): Promise<Response> {
  await connection();
  const log = requestLogger(getRequestId(request.headers), { route: "cron/tick" });
  try {
    if (!hasBearerSecret(request.headers, env().CRON_SECRET)) throw errors.unauthenticated("Invalid cron secret.");
    registerAllJobs();
    await enqueueDailyLinkCheck().catch(() => false);
    const result = await drainJobs({ budgetMs: 45_000 });
    // Safety net for scheduled posts whose job was never enqueued (see posts/service.ts).
    const scheduledSettled = await publishDueScheduledPosts();
    const rolledUp = await rollupRecentDays();
    log.info({ ...result, scheduledSettled, rolledUp }, "cron tick finished");
    return Response.json({ ...result, scheduledSettled, rolledUp }, { headers: { "cache-control": "no-store" } });
  } catch (err) {
    if (!isExpectedError(err)) log.error({ err }, "cron tick failed");
    return toHttpResponse(err);
  }
}

export const GET = handle;
export const POST = handle;
