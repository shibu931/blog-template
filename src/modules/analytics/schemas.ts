import { z } from "zod";

export const CLIENT_EVENT_TYPES = [
  "page_view",
  "engagement",
  "scroll_depth",
  "article_complete",
  "internal_click",
  "external_click",
  "share",
  "search",
] as const;
export const SERVER_EVENT_TYPES = ["comment", "like", "bookmark"] as const;
export type ClientEventType = (typeof CLIENT_EVENT_TYPES)[number];
export type ServerEventType = (typeof SERVER_EVENT_TYPES)[number];

const token = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/);
const short = z.string().max(100);

const utmSchema = z
  .object({
    source: short.optional(),
    medium: short.optional(),
    campaign: short.optional(),
    term: short.optional(),
    content: short.optional(),
  })
  .strict();

const eventSchema = z
  .object({
    id: token,
    type: z.enum(CLIENT_EVENT_TYPES),
    path: z.string().max(512).startsWith("/"),
    /** Referrer host (page_view only). */
    ref: z.string().max(100).optional(),
    utm: utmSchema.optional(),
    /** Active milliseconds since the previous engagement event (engagement only). */
    activeMs: z.number().int().min(0).max(120_000).optional(),
    depth: z.union([z.literal(25), z.literal(50), z.literal(75), z.literal(100)]).optional(),
    target: z.string().max(256).optional(),
    network: z.string().max(20).optional(),
    query: z.string().max(200).optional(),
  })
  .strict();

export const collectSchema = z
  .object({ v: z.literal(1), sid: token, events: z.array(eventSchema).min(1).max(20) })
  .strict();
export type CollectPayload = z.infer<typeof collectSchema>;
export type CollectEvent = CollectPayload["events"][number];

/** Largest request body accepted by /api/collect. */
export const MAX_COLLECT_BYTES = 16 * 1024;
