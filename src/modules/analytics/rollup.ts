import "server-only";
import { AnalyticsAggregates, AnalyticsEvents, AnalyticsSessions } from "./model";

/**
 * Daily roll-ups. Dashboards read these (never raw events) for every full day.
 *
 * A day is computed from raw data and *replaces* its aggregate rows, so recomputing a day
 * (late events, a retried job) never double-counts. Days that have not been rolled up yet,
 * including today, are computed on demand by the same function (queries.ts), so numbers
 * are right even if the daily cron has not run.
 */
export const DAY_MS = 86_400_000;
export const DIMENSIONS = [
  "site",
  "page",
  "post",
  "author",
  "category",
  "source",
  "referrer",
  "campaign",
  "device",
  "country",
  "search",
] as const;
export type Dimension = (typeof DIMENSIONS)[number];

export interface Metrics {
  pageviews: number;
  articleViews: number;
  visitors: number;
  sessions: number;
  bounces: number;
  engagedSessions: number;
  engagedMs: number;
  scroll25: number;
  scroll50: number;
  scroll75: number;
  scroll100: number;
  completions: number;
  internalClicks: number;
  externalClicks: number;
  shares: number;
  comments: number;
  likes: number;
  bookmarks: number;
  searches: number;
}

export const emptyMetrics = (): Metrics => ({
  pageviews: 0,
  articleViews: 0,
  visitors: 0,
  sessions: 0,
  bounces: 0,
  engagedSessions: 0,
  engagedMs: 0,
  scroll25: 0,
  scroll50: 0,
  scroll75: 0,
  scroll100: 0,
  completions: 0,
  internalClicks: 0,
  externalClicks: 0,
  shares: 0,
  comments: 0,
  likes: 0,
  bookmarks: 0,
  searches: 0,
});

export interface BucketRow {
  dim: Dimension;
  key: string;
  metrics: Metrics;
}

/** Event field per dimension (events carry the attribution of their session). */
const EVENT_KEY: Record<Dimension, string | null> = {
  site: null,
  page: "$path",
  post: "$postId",
  author: "$authorId",
  category: "$categoryId",
  source: "$channel",
  referrer: "$referrerHost",
  campaign: "$utm.campaign",
  device: "$device",
  country: "$country",
  search: "$props.query",
};
const SESSION_KEY: Partial<Record<Dimension, string | null>> = {
  site: null,
  page: "$landingPath",
  source: "$channel",
  referrer: "$referrerHost",
  campaign: "$utm.campaign",
  device: "$device",
  country: "$country",
};

const count = (type: string) => ({ $sum: { $cond: [{ $eq: ["$type", type] }, 1, 0] } });
const depth = (n: number) => ({
  $sum: { $cond: [{ $and: [{ $eq: ["$type", "scroll_depth"] }, { $eq: ["$props.depth", n] }] }, 1, 0] },
});

/** Everything that happened in [start, start + 1 day), by dimension. */
export async function computeDay(start: Date): Promise<BucketRow[]> {
  const end = new Date(start.getTime() + DAY_MS);
  const rows = new Map<string, BucketRow>();
  const row = (dim: Dimension, key: string): Metrics => {
    const id = `${dim}\u0000${key}`;
    let r = rows.get(id);
    if (!r) rows.set(id, (r = { dim, key, metrics: emptyMetrics() }));
    return r.metrics;
  };

  row("site", ""); // every computed day has a site row, so empty days count as rolled up
  await Promise.all(
    DIMENSIONS.map(async (dim) => {
      const idExpr = EVENT_KEY[dim];
      const match: Record<string, unknown> = { ts: { $gte: start, $lt: end } };
      if (dim === "search") match.type = "search";
      else if (["source", "referrer", "campaign", "device", "country"].includes(dim)) match.channel = { $ne: "server" };
      const groups = await AnalyticsEvents().aggregate<{
        _id: unknown;
        pageviews: number;
        articleViews: number;
        visitors: string[];
        engagedMs: number;
        scroll25: number;
        scroll50: number;
        scroll75: number;
        scroll100: number;
        completions: number;
        internalClicks: number;
        externalClicks: number;
        shares: number;
        comments: number;
        likes: number;
        bookmarks: number;
        searches: number;
      }>(
        [
          { $match: match },
          {
            $group: {
              _id: idExpr,
              pageviews: count("page_view"),
              articleViews: count("article_view"),
              visitors: { $addToSet: { $cond: [{ $eq: ["$type", "page_view"] }, "$vid", "$$REMOVE"] } },
              engagedMs: { $sum: { $cond: [{ $eq: ["$type", "engagement"] }, "$props.activeMs", 0] } },
              scroll25: depth(25),
              scroll50: depth(50),
              scroll75: depth(75),
              scroll100: depth(100),
              completions: count("article_complete"),
              internalClicks: count("internal_click"),
              externalClicks: count("external_click"),
              shares: count("share"),
              comments: count("comment"),
              likes: count("like"),
              bookmarks: count("bookmark"),
              searches: count("search"),
            },
          },
        ],
        { allowDiskUse: true },
      );
      for (const g of groups) {
        if (idExpr !== null && (g._id === null || g._id === undefined || g._id === "")) continue;
        const m = row(dim, g._id === null || g._id === undefined ? "" : String(g._id));
        m.pageviews = g.pageviews;
        m.articleViews = g.articleViews;
        m.visitors = g.visitors.filter(Boolean).length;
        m.engagedMs = g.engagedMs;
        m.scroll25 = g.scroll25;
        m.scroll50 = g.scroll50;
        m.scroll75 = g.scroll75;
        m.scroll100 = g.scroll100;
        m.completions = g.completions;
        m.internalClicks = g.internalClicks;
        m.externalClicks = g.externalClicks;
        m.shares = g.shares;
        m.comments = g.comments;
        m.likes = g.likes;
        m.bookmarks = g.bookmarks;
        m.searches = g.searches;
      }
    }),
  );

  // Session metrics: a session belongs to the day it started. Bounce = one page view and under
  // 10 s engaged; engaged = 10 s or more engaged, two or more page views, or a conversion.
  await Promise.all(
    (Object.keys(SESSION_KEY) as Dimension[]).map(async (dim) => {
      const idExpr = SESSION_KEY[dim] ?? null;
      const groups = await AnalyticsSessions().aggregate<{
        _id: unknown;
        sessions: number;
        bounces: number;
        engaged: number;
      }>([
        { $match: { startedAt: { $gte: start, $lt: end }, pageviews: { $gt: 0 } } },
        {
          $group: {
            _id: idExpr,
            sessions: { $sum: 1 },
            bounces: {
              $sum: { $cond: [{ $and: [{ $eq: ["$pageviews", 1] }, { $lt: ["$engagedMs", 10_000] }] }, 1, 0] },
            },
            engaged: {
              $sum: {
                $cond: [
                  {
                    $or: [{ $gte: ["$engagedMs", 10_000] }, { $gte: ["$pageviews", 2] }, { $gt: ["$conversions", 0] }],
                  },
                  1,
                  0,
                ],
              },
            },
          },
        },
      ]);
      for (const g of groups) {
        if (idExpr !== null && (g._id === null || g._id === undefined || g._id === "")) continue;
        const m = row(dim, g._id === null || g._id === undefined ? "" : String(g._id));
        m.sessions = g.sessions;
        m.bounces = g.bounces;
        m.engagedSessions = g.engaged;
      }
    }),
  );

  return [...rows.values()];
}

/** Recompute and store one day. Replaces every row of that day, so it is safe to repeat. */
export async function rollupDay(start: Date, now = new Date()): Promise<number> {
  const rows = await computeDay(start);
  await AnalyticsAggregates().deleteMany({ grain: "day", bucketStart: start });
  if (rows.length > 0) {
    await AnalyticsAggregates().insertMany(
      rows.map((r) => ({
        grain: "day" as const,
        bucketStart: start,
        dim: r.dim,
        key: r.key,
        metrics: r.metrics,
        computedAt: now,
      })),
      { ordered: false },
    );
  }
  return rows.length;
}

export const utcDayStart = (date: Date) =>
  new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));

/**
 * Finalises completed days: yesterday and the two days before (late events), plus any earlier
 * day in the last `lookbackDays` that has events but no aggregates.
 */
export async function rollupRecentDays(now = new Date(), lookbackDays = 14): Promise<number> {
  const today = utcDayStart(now);
  const days: Date[] = [];
  for (let i = 1; i <= lookbackDays; i++) days.push(new Date(today.getTime() - i * DAY_MS));
  const have = new Set(
    (
      await AnalyticsAggregates()
        .find({ grain: "day", dim: "site", bucketStart: { $gte: days[days.length - 1] } }, { bucketStart: 1 })
        .lean<{ bucketStart: Date }[]>()
    ).map((r) => r.bucketStart.getTime()),
  );
  let done = 0;
  for (const [i, day] of days.entries()) {
    if (i < 3 || !have.has(day.getTime())) {
      await rollupDay(day, now);
      done++;
    }
  }
  return done;
}
