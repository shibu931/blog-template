"use server";

import { revalidatePath } from "next/cache";
import { defineAction } from "@/server/actions/define-action";
import { deleteMessage, submitContactMessage, updateMessage } from "./service";
import { contactMessageSchema, messageIdSchema, messageUpdateSchema } from "./shared";

const HOUR = 60 * 60_000;

/** Public: anyone may send a message, five an hour per network address (or account). */
export const sendContactMessageAction = defineAction({
  name: "messages.send",
  access: { public: true },
  input: contactMessageSchema,
  rateLimit: { limit: 5, windowMs: HOUR },
  handler: async ({ input, meta }) => submitContactMessage(input, { ipHash: meta.ipHash ?? null }),
});

export const updateMessageAction = defineAction({
  name: "messages.update",
  access: { permissions: ["message.read"] },
  input: messageUpdateSchema,
  rateLimit: { limit: 600, windowMs: HOUR },
  handler: async ({ input, auth }) => {
    await updateMessage(auth.actor, input);
    revalidatePath("/admin/messages", "layout");
    return { id: input.id };
  },
});

export const deleteMessageAction = defineAction({
  name: "messages.delete",
  access: { permissions: ["message.manage"] },
  input: messageIdSchema,
  rateLimit: { limit: 300, windowMs: HOUR },
  handler: async ({ input, auth }) => {
    await deleteMessage(auth.actor, input);
    revalidatePath("/admin/messages", "layout");
    return { id: input.id };
  },
});
