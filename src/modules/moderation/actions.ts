"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { defineAction } from "@/server/actions/define-action";
import { createReport, listQueue, listSuspiciousAccounts, markCommentSpam, resolveItem } from "./service";
import { createReportSchema, listQueueSchema, resolveItemSchema } from "./shared";

export const createReportAction = defineAction({
  name: "moderation.report",
  access: { permissions: ["report.create"] },
  input: createReportSchema,
  rateLimit: { limit: 20, windowMs: 60 * 60_000 },
  handler: async ({ input, auth }) => createReport(auth.actor, input),
});

export const listQueueAction = defineAction({
  name: "moderation.list",
  access: { permissions: ["moderation.queue"] },
  input: listQueueSchema,
  rateLimit: { limit: 600, windowMs: 60 * 60_000 },
  handler: async ({ input, auth }) => listQueue(auth.actor, input),
});

export const listSuspiciousAccountsAction = defineAction({
  name: "moderation.accounts",
  access: { permissions: ["moderation.queue"] },
  input: z.object({}),
  rateLimit: { limit: 120, windowMs: 60 * 60_000 },
  handler: async ({ auth }) => listSuspiciousAccounts(auth.actor),
});

export const resolveItemAction = defineAction({
  name: "moderation.resolve",
  access: { permissions: ["moderation.decide"] },
  input: resolveItemSchema,
  rateLimit: { limit: 600, windowMs: 60 * 60_000 },
  handler: async ({ input, auth }) => {
    const result = await resolveItem(auth.actor, input);
    revalidatePath("/admin/moderation");
    return result;
  },
});

export const markCommentSpamAction = defineAction({
  name: "moderation.markSpam",
  access: { permissions: ["moderation.decide", "comment.moderate"] },
  input: resolveItemSchema.pick({ id: true, note: true }),
  rateLimit: { limit: 600, windowMs: 60 * 60_000 },
  handler: async ({ input, auth }) => {
    const result = await markCommentSpam(auth.actor, input);
    revalidatePath("/admin/moderation");
    revalidatePath("/admin/comments");
    return result;
  },
});
