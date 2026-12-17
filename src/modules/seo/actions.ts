"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { defineAction } from "@/server/actions/define-action";
import { enqueueJob } from "@/server/jobs/queue";
import { getHealthReport, listBrokenLinks } from "./service";

export const getHealthReportAction = defineAction({
  name: "seo.health",
  access: { permissions: ["seo.manage"] },
  input: z.object({}),
  rateLimit: { limit: 120, windowMs: 60 * 60_000 },
  handler: async ({ auth }) => getHealthReport(auth.actor),
});

export const listBrokenLinksAction = defineAction({
  name: "seo.brokenLinks",
  access: { permissions: ["seo.manage"] },
  input: z.object({}),
  rateLimit: { limit: 120, windowMs: 60 * 60_000 },
  handler: async ({ auth }) => listBrokenLinks(auth.actor),
});

/** Queues a link check; the daily cron (or any cron tick) runs it. */
export const requestLinkCheckAction = defineAction({
  name: "seo.requestLinkCheck",
  access: { permissions: ["seo.manage"] },
  input: z.object({}),
  rateLimit: { limit: 10, windowMs: 60 * 60_000 },
  handler: async () => {
    const job = await enqueueJob("seo.checkLinks", {}, { dedupeKey: "seo.checkLinks" });
    revalidatePath("/admin/seo");
    return { queued: !job.deduplicated };
  },
});
