"use server";

import { defineAction } from "@/server/actions/define-action";
import { getRealtime } from "./queries";
import { z } from "zod";

export const getRealtimeAction = defineAction({
  name: "analytics.realtime",
  access: { permissions: ["analytics.site"] },
  input: z.object({}),
  rateLimit: { limit: 600, windowMs: 60 * 60_000 },
  handler: async ({ auth }) => getRealtime(auth.actor),
});
