import "server-only";
import { Types } from "mongoose";
import { getPostAnalyticsRef, type PostAnalyticsRef } from "@/modules/posts";
import { getSettings } from "@/modules/settings";
import { AnalyticsEvents, AnalyticsSessions } from "./model";
import { classifyChannel, cleanUtm, normalizeQuery, type DeviceInfo, type Utm } from "./classify";
import type { CollectEvent, ServerEventType } from "./schemas";

export interface CollectContext {
  sid: string;
  vid: string;
  device: DeviceInfo;
  country: string;
  ownHost: string;
  now: Date;
}

const SESSION_VIEW_WINDOW_MS = 30 * 60_000;
const CONVERSIONS = new Set(["comment", "like", "bookmark", "share"]);
const oid = (id: string) => new Types.ObjectId(id);

const POST_PATH = /^\/content\/([a-z0-9][a-z0-9-]*)$/;

function cleanPath(path: string): string {
  // Query strings and fragments are never stored (they can carry tokens or personal data).
  const bare = path.split(/[?#]/)[0] ?? "/";
  return bare.length > 1 ? bare.replace(/\/+$/, "") : bare;
}

interface Attribution {
  channel: string;
  referrerHost: string;
  utm?: Utm;
}

/**
 * Stores a batch of events from one browser tab. Idempotent: every event has a client id
 * with a unique index, so a retried beacon inserts nothing twice, and the session counters
 * move only for events that were actually new. `article_view` additionally gets a
 * deterministic id per (session, post, 30 minutes), so reloads and refresh loops count once.
 */
export async function ingestEvents(events: CollectEvent[], ctx: CollectContext): Promise<{ stored: number }> {
  if (!(await getSettings("analytics")).enabled) return { stored: 0 };

  const refs = new Map<string, PostAnalyticsRef | null>();
  const resolve = async (path: string) => {
    const slug = POST_PATH.exec(path)?.[1];
    if (!slug) return null;
    if (!refs.has(slug)) refs.set(slug, await getPostAnalyticsRef({ slug }, ctx.now));
    return refs.get(slug) ?? null;
  };

  const first = events.find((e) => e.type === "page_view");
  const attribution: Attribution = {
    referrerHost: first?.ref ?? "",
    utm: cleanUtm(first?.utm),
    channel: classifyChannel(first?.ref ?? "", cleanUtm(first?.utm), ctx.ownHost),
  };

  type Doc = Record<string, unknown> & { eventId: string; type: string };
  const docs: Doc[] = [];
  for (const e of events) {
    const path = cleanPath(e.path);
    const post = await resolve(path);
    const base = {
      ts: ctx.now,
      sid: ctx.sid,
      vid: ctx.vid,
      path,
      ...(post
        ? {
            postId: oid(post.id),
            authorId: oid(post.authorId),
            ...(post.categoryId ? { categoryId: oid(post.categoryId) } : {}),
          }
        : {}),
      channel: attribution.channel,
      referrerHost: attribution.referrerHost,
      ...(attribution.utm ? { utm: attribution.utm } : {}),
      device: ctx.device.type,
      browser: ctx.device.browser,
      os: ctx.device.os,
      country: ctx.country,
    };
    const props: Record<string, unknown> = {};
    if (e.type === "engagement") props.activeMs = e.activeMs ?? 0;
    if (e.type === "scroll_depth") props.depth = e.depth;
    if (e.type === "internal_click") props.target = cleanPath(e.target ?? "");
    if (e.type === "external_click") props.target = (e.target ?? "").slice(0, 100);
    if (e.type === "share") props.network = e.network;
    if (e.type === "search") props.query = normalizeQuery(e.query ?? "");
    if (e.type === "search" && !props.query) continue;
    if ((e.type === "engagement" || e.type === "scroll_depth" || e.type === "article_complete") && !post) continue;
    docs.push({
      ...base,
      eventId: `${ctx.sid}:${e.id}`,
      type: e.type,
      ...(Object.keys(props).length ? { props } : {}),
    });
    if (e.type === "page_view" && post) {
      const window = Math.floor(ctx.now.getTime() / SESSION_VIEW_WINDOW_MS);
      docs.push({ ...base, eventId: `av:${ctx.sid}:${post.id}:${window}`, type: "article_view" });
    }
  }
  if (docs.length === 0) return { stored: 0 };

  const result = await AnalyticsEvents().bulkWrite(
    docs.map((doc) => ({
      updateOne: { filter: { eventId: doc.eventId }, update: { $setOnInsert: doc }, upsert: true },
    })),
    { ordered: false },
  );
  const inserted = new Set(Object.keys(result.upsertedIds ?? {}).map(Number));
  const fresh = docs.filter((_, i) => inserted.has(i));
  if (fresh.length === 0) return { stored: 0 };

  const pageviews = fresh.filter((d) => d.type === "page_view").length;
  const engagedMs = fresh.reduce(
    (sum, d) => sum + (d.type === "engagement" ? Number((d.props as { activeMs?: number }).activeMs ?? 0) : 0),
    0,
  );
  const conversions = fresh.filter((d) => CONVERSIONS.has(d.type)).length;
  const lastPath = [...fresh].reverse().find((d) => d.type === "page_view")?.path as string | undefined;
  await AnalyticsSessions().updateOne(
    { sid: ctx.sid },
    {
      $setOnInsert: {
        sid: ctx.sid,
        startedAt: ctx.now,
        landingPath: lastPath ?? cleanPath(events[0]?.path ?? "/"),
        channel: attribution.channel,
        referrerHost: attribution.referrerHost,
        ...(attribution.utm ? { utm: attribution.utm } : {}),
        device: ctx.device.type,
        country: ctx.country,
      },
      $set: { lastSeenAt: ctx.now, vid: ctx.vid, ...(lastPath ? { exitPath: lastPath } : {}) },
      $inc: { pageviews, engagedMs, conversions },
    },
    { upsert: true },
  );
  return { stored: fresh.length };
}

/**
 * Events the browser can't be trusted to report (comment, like, bookmark) are recorded by
 * the service that performed them. Best effort: analytics must never break the action.
 */
export async function recordServerEvent(type: ServerEventType, postId: string, now = new Date()): Promise<void> {
  try {
    const post = await getPostAnalyticsRef({ id: postId }, now);
    if (!post) return;
    await AnalyticsEvents().create({
      eventId: `srv:${new Types.ObjectId().toString()}`,
      ts: now,
      type,
      path: "",
      postId: oid(post.id),
      authorId: oid(post.authorId),
      ...(post.categoryId ? { categoryId: oid(post.categoryId) } : {}),
      channel: "server",
    });
  } catch {
    /* analytics is best effort */
  }
}
