import "server-only";
import { type Types } from "mongoose";
import { recordAudit } from "@/modules/audit";
import { getPublicPage } from "@/modules/pages";
import { can, type Actor } from "@/modules/rbac";
import { errors } from "@/server/errors";
import { enforceRateLimit } from "@/server/rate-limit";
import { ContactMessages } from "./model";
import {
  contactMessageSchema,
  messageIdSchema,
  messageUpdateSchema,
  type MessageBox,
  type MessageDTO,
  type MessageListItem,
} from "./shared";

/** Whole-site ceiling, so a botnet cannot fill the inbox (per-sender limits are in the action). */
export const CONTACT_DAILY_LIMIT = 300;
/** A real person takes longer than this to fill in the form. */
export const MIN_FILL_MS = 3000;
const SPAM_TTL_MS = 30 * 24 * 60 * 60_000;
const PAGE_SIZE = 30;

type MessageDoc = {
  _id: Types.ObjectId;
  name: string;
  email: string;
  subject: string;
  message: string;
  pageSlug: string;
  status: "new" | "read" | "archived";
  spam: boolean;
  spamReason: string;
  createdAt: Date;
};

/** Why a message looks automated, or "" when it does not. Pure. */
export function spamReasonFor(input: { message: string; subject: string; name: string }, fillMs: number | null) {
  if (fillMs !== null && fillMs < MIN_FILL_MS) return "Sent faster than a person can type.";
  const text = `${input.name} ${input.subject} ${input.message}`;
  const links = text.match(/https?:\/\/|www\./gi)?.length ?? 0;
  if (links > 3) return "Contains many links.";
  if (/<a\s|\[url=/i.test(text)) return "Contains link markup.";
  return "";
}

/**
 * Stores a contact form message for the page at `input.page`, which must be published with
 * its form switched on. Honeypot hits are accepted silently and dropped, so bots learn nothing.
 */
export async function submitContactMessage(
  input: unknown,
  meta: { ipHash: string | null },
  now = Date.now(),
): Promise<{ ok: true }> {
  const data = contactMessageSchema.parse(input);
  if (data.website) return { ok: true };
  const page = await getPublicPage(data.page);
  if (!page?.contactForm) throw errors.notFound("This page has no contact form.");
  await enforceRateLimit("contact:site", { limit: CONTACT_DAILY_LIMIT, windowMs: 24 * 60 * 60_000 });

  const fillMs = data.startedAt !== undefined ? now - data.startedAt : null;
  const spamReason = spamReasonFor(data, fillMs);
  await ContactMessages().create({
    name: data.name,
    email: data.email,
    subject: data.subject,
    message: data.message,
    pageSlug: page.slug,
    spam: !!spamReason,
    spamReason,
    ipHash: meta.ipHash,
    ...(spamReason ? { expireAt: new Date(now + SPAM_TTL_MS) } : {}),
  });
  return { ok: true };
}

// ---------- inbox ----------

const requireRead = (actor: Actor) => {
  if (!can(actor, "message.read")) throw errors.forbidden();
};
const requireManage = (actor: Actor) => {
  if (!can(actor, "message.manage")) throw errors.forbidden();
};

const BOX_FILTER: Record<MessageBox, Record<string, unknown>> = {
  inbox: { spam: false, status: { $ne: "archived" } },
  archived: { spam: false, status: "archived" },
  spam: { spam: true },
};

function toItem(d: MessageDoc): MessageListItem {
  return {
    id: d._id.toString(),
    name: d.name,
    email: d.email,
    subject: d.subject,
    preview: d.message.slice(0, 160),
    status: d.status,
    spam: d.spam,
    createdAt: d.createdAt.toISOString(),
  };
}

export async function listMessages(
  actor: Actor,
  box: MessageBox,
  page = 1,
): Promise<{ items: MessageListItem[]; total: number; pageSize: number }> {
  requireRead(actor);
  const filter = BOX_FILTER[box];
  const [docs, total] = await Promise.all([
    ContactMessages()
      .find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * PAGE_SIZE)
      .limit(PAGE_SIZE)
      .lean<MessageDoc[]>(),
    ContactMessages().countDocuments(filter),
  ]);
  return { items: docs.map(toItem), total, pageSize: PAGE_SIZE };
}

export async function countNewMessages(actor: Actor): Promise<number> {
  if (!can(actor, "message.read")) return 0;
  return ContactMessages().countDocuments({ spam: false, status: "new" });
}

/** One message. Reading has no side effects; the page marks it read from the browser. */
export async function getMessage(actor: Actor, input: unknown): Promise<MessageDTO> {
  requireRead(actor);
  const { id } = messageIdSchema.parse(input);
  const found = await ContactMessages().findById(id).lean<MessageDoc>();
  if (!found) throw errors.notFound("Message not found.");
  return { ...toItem(found), message: found.message, pageSlug: found.pageSlug, spamReason: found.spamReason };
}

export async function updateMessage(actor: Actor, input: unknown): Promise<void> {
  const { id, action } = messageUpdateSchema.parse(input);
  if (action === "read" || action === "unread") requireRead(actor);
  else requireManage(actor);
  const update: Record<string, unknown> =
    action === "read"
      ? { $set: { status: "read" } }
      : action === "unread"
        ? { $set: { status: "new" } }
        : action === "archive"
          ? { $set: { status: "archived" } }
          : action === "unarchive"
            ? { $set: { status: "read" } }
            : action === "spam"
              ? { $set: { spam: true, spamReason: "Marked as spam.", expireAt: new Date(Date.now() + SPAM_TTL_MS) } }
              : { $set: { spam: false, spamReason: "" }, $unset: { expireAt: 1 } };
  const res = await ContactMessages().updateOne({ _id: id }, update);
  if (res.matchedCount === 0) throw errors.notFound("Message not found.");
  if (action !== "read" && action !== "unread") {
    await recordAudit({ actor, action: `message.${action}`, targetType: "message", targetId: id });
  }
}

export async function deleteMessage(actor: Actor, input: unknown): Promise<void> {
  requireManage(actor);
  const { id } = messageIdSchema.parse(input);
  const res = await ContactMessages().deleteOne({ _id: id });
  if (res.deletedCount === 0) throw errors.notFound("Message not found.");
  await recordAudit({ actor, action: "message.deleted", targetType: "message", targetId: id });
}
