import { z } from "zod";

/** Client-safe exports of the messages module. */

export const MESSAGE_BOXES = ["inbox", "archived", "spam"] as const;
export type MessageBox = (typeof MESSAGE_BOXES)[number];

/** What the public contact form sends. `website` is a honeypot; `startedAt` when the form appeared. */
export const contactMessageSchema = z.object({
  name: z.string().trim().min(1, "Enter your name.").max(80),
  email: z.string().trim().toLowerCase().max(200).pipe(z.email("Enter a valid email address.")),
  subject: z.string().trim().max(120).default(""),
  message: z
    .string()
    .trim()
    .min(10, "Write at least a sentence (10 characters).")
    .max(5000, "Keep it under 5,000 characters."),
  page: z.string().regex(/^[a-z0-9-]{1,80}$/),
  website: z.string().max(200).optional(),
  startedAt: z.number().int().optional(),
});
export type ContactMessageInput = z.input<typeof contactMessageSchema>;

const objectId = z.string().regex(/^[a-f0-9]{24}$/);
export const messageIdSchema = z.object({ id: objectId });
export const messageUpdateSchema = z.object({
  id: objectId,
  action: z.enum(["read", "unread", "archive", "unarchive", "spam", "not-spam"]),
});

export interface MessageListItem {
  id: string;
  name: string;
  email: string;
  subject: string;
  preview: string;
  status: "new" | "read" | "archived";
  spam: boolean;
  createdAt: string;
}

export interface MessageDTO extends MessageListItem {
  message: string;
  pageSlug: string;
  spamReason: string;
}
