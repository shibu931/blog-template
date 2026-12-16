"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { objectIdSchema } from "@/modules/users/shared";
import { defineAction } from "@/server/actions/define-action";
import { markNotificationsRead } from "./service";

export const markNotificationsReadAction = defineAction({
  name: "notifications.markRead",
  access: { authenticated: true },
  // Omitted ids = mark all. The service only ever touches the actor's own notifications.
  input: z.object({ ids: z.array(objectIdSchema).min(1).max(100).optional() }),
  handler: async ({ input, auth }) => {
    const updated = await markNotificationsRead(auth.actor, input.ids);
    revalidatePath("/admin", "layout");
    return { updated };
  },
});
