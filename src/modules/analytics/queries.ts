import "server-only";
import { getPostBasics, listPostBasics, listPostIdsByAuthor } from "@/modules/posts";
import { can, type Actor } from "@/modules/rbac";
import { errors } from "@/server/errors";
import { AnalyticsAggregates, AnalyticsEvents } from "./model";
import { computeDay, DAY_MS, emptyMetrics, type Dimension, type Metrics } from "./rollup";
import type { AuthorReport, DailyPoint, PostReport, RankedRow, RealtimeReport, SiteReport, TotalsDTO } from "./shared";

/** At most this many not-yet-rolled-up days are computed per request. */
const MAX_LIVE_DAYS = 31;

export interface Range {
  from: Date;
  toExclusive: Date;
}

const METRIC_KEYS = Object.keys(emptyMetrics()) as (keyof Metrics)[];

function add(into: Metrics, from: Partial<Metrics>): void {
  for (const k of METRIC_KEYS) into[k] += from[k] ?? 0;
}

function daysOf(range: Range): Date[] {
  const out: Date[] = [];
  for (let t = range.from.getTime(); t < range.toExclusive.getTime(); t += DAY_MS) out.push(new Date(t));
  return out;
}

interface Loaded {
  /** Per day, per dimension, per key. */
  days: Map<number, Map<string, Metrics>>;
  /** Days that could not be loaded (too many unrolled days in one request). */
  incomplete: boolean;
}

const cell = (dim: string, key: string) => `${dim}\u0000${key}`;

/** Stored aggregates for the range, plus on-demand computation for days not rolled up yet. */
async function loadRange(
  range: Range,
  dims: readonly Dimension[],
  keys?: { dim: Dimension; keys: string[] },
): Promise<Loaded> {
  const days = daysOf(range);
  const filter: Record<string, unknown> = { grain: "day", bucketStart: { $gte: range.from, $lt: range.toExclusive } };
  const rows = await AnalyticsAggregates()
    .find({ ...filter, dim: { $in: [...new Set<Dimension>([...dims, "site"])] } })
    .lean<{ bucketStart: Date; dim: Dimension; key: string; metrics: Metrics }[]>();

  const out = new Map<number, Map<string, Metrics>>();
  const rolled = new Set<number>();
  for (const r of rows) {
    const t = r.bucketStart.getTime();
    if (r.dim === "site") rolled.add(t);
    if (!dims.includes(r.dim)) continue;
    if (keys && r.dim === keys.dim && !keys.keys.includes(r.key)) continue;
    let day = out.get(t);
    if (!day) out.set(t, (day = new Map()));
    day.set(cell(r.dim, r.key), { ...emptyMetrics(), ...r.metrics });
  }

  const missing = days.filter((d) => !rolled.has(d.getTime()));
  // One cheap query finds which missing days have any events at all; empty days need no work.
  let withEvents = new Set<number>();
  if (missing.length > 0) {
    const first = missing[0] as Date;
    const found = await AnalyticsEvents().aggregate<{ _id: Date }>([
      { $match: { ts: { $gte: first, $lt: range.toExclusive } } },
      { $group: { _id: { $dateTrunc: { date: "$ts", unit: "day", timezone: "UTC" } } } },
    ]);
    withEvents = new Set(found.map((f) => f._id.getTime()));
  }
  const pending = missing.filter((d) => withEvents.has(d.getTime()));
  const live = pending.slice(-MAX_LIVE_DAYS);
  for (const day of live) {
    const computed = await computeDay(day);
    const map = new Map<string, Metrics>();
    for (const r of computed) {
      if (!dims.includes(r.dim)) continue;
      if (keys && r.dim === keys.dim && !keys.keys.includes(r.key)) continue;
      map.set(cell(r.dim, r.key), r.metrics);
    }
    out.set(day.getTime(), map);
  }
  return { days: out, incomplete: pending.length > live.length };
}

function totalsFor(loaded: Loaded, dim: Dimension, key: string): Metrics {
  const total = emptyMetrics();
  for (const day of loaded.days.values()) {
    const m = day.get(cell(dim, key));
    if (m) add(total, m);
  }
  return total;
}

function seriesFor(loaded: Loaded, range: Range, dim: Dimension, key: string): DailyPoint[] {
  return daysOf(range).map((d) => ({
    day: d.toISOString().slice(0, 10),
    ...toTotals(loaded.days.get(d.getTime())?.get(cell(dim, key)) ?? emptyMetrics()),
  }));
}

function ranked(loaded: Loaded, dim: Dimension, limit: number): { key: string; m: Metrics }[] {
  const sums = new Map<string, Metrics>();
  for (const day of loaded.days.values()) {
    for (const [id, m] of day) {
      const [d, key] = id.split("\u0000") as [string, string];
      if (d !== dim) continue;
      let acc = sums.get(key);
      if (!acc) sums.set(key, (acc = emptyMetrics()));
      add(acc, m);
    }
  }
  return [...sums.entries()]
    .map(([key, m]) => ({ key, m }))
    .sort((a, b) => b.m.pageviews + b.m.articleViews + b.m.searches - (a.m.pageviews + a.m.articleViews + a.m.searches))
    .slice(0, limit);
}

export function toTotals(m: Metrics): TotalsDTO {
  const views = m.articleViews;
  return {
    pageviews: m.pageviews,
    articleViews: m.articleViews,
    visitors: m.visitors,
    sessions: m.sessions,
    bounceRate: m.sessions ? m.bounces / m.sessions : null,
    engagedRate: m.sessions ? m.engagedSessions / m.sessions : null,
    avgEngagedSec: views ? Math.round(m.engagedMs / views / 1000) : null,
    completionRate: views ? m.completions / views : null,
    completions: m.completions,
    scroll: { 25: m.scroll25, 50: m.scroll50, 75: m.scroll75, 100: m.scroll100 },
    clicks: { internal: m.internalClicks, external: m.externalClicks },
    shares: m.shares,
    comments: m.comments,
    likes: m.likes,
    bookmarks: m.bookmarks,
    searches: m.searches,
  };
}

const rank = (key: string, m: Metrics, label = key): RankedRow => ({
  key,
  label: label || "(none)",
  pageviews: m.pageviews,
  visitors: m.visitors,
  sessions: m.sessions,
  articleViews: m.articleViews,
  engagedRate: m.sessions ? m.engagedSessions / m.sessions : null,
  avgEngagedSec: m.articleViews ? Math.round(m.engagedMs / m.articleViews / 1000) : null,
  completionRate: m.articleViews ? m.completions / m.articleViews : null,
  engagements: m.comments + m.likes + m.bookmarks + m.shares,
});

export function previousRange(range: Range): Range {
  const span = range.toExclusive.getTime() - range.from.getTime();
  return { from: new Date(range.from.getTime() - span), toExclusive: range.from };
}

function requireSite(actor: Actor): void {
  if (!can(actor, "analytics.site")) throw errors.forbidden();
}

export async function getSiteReport(actor: Actor, range: Range): Promise<SiteReport> {
  requireSite(actor);
  const prev = previousRange(range);
  const [cur, before] = await Promise.all([
    loadRange(range, ["site", "post", "source", "referrer", "campaign", "device", "country", "search", "category"]),
    loadRange(prev, ["site"]),
  ]);
  const posts = ranked(cur, "post", 15);
  const titles = await listPostBasics(posts.map((p) => p.key));
  const list = (dim: Dimension, n = 10) => ranked(cur, dim, n).map((r) => rank(r.key, r.m));
  return {
    range: {
      from: range.from.toISOString().slice(0, 10),
      to: new Date(range.toExclusive.getTime() - DAY_MS).toISOString().slice(0, 10),
    },
    incomplete: cur.incomplete,
    totals: toTotals(totalsFor(cur, "site", "")),
    previous: toTotals(totalsFor(before, "site", "")),
    daily: seriesFor(cur, range, "site", ""),
    posts: posts.map((p) => {
      const b = titles.get(p.key);
      return { ...rank(p.key, p.m, b?.title ?? "(removed post)"), href: b ? `/admin/analytics/posts/${b.id}` : null };
    }),
    sources: list("source"),
    referrers: list("referrer"),
    campaigns: list("campaign"),
    devices: list("device"),
    countries: list("country"),
    searches: ranked(cur, "search", 10).map((r) => ({ query: r.key, count: r.m.searches })),
  };
}

/** Post analytics: own posts with `analytics.post.own`, any post with `analytics.post.any`. */
export async function getPostReport(actor: Actor, postId: string, range: Range): Promise<PostReport> {
  const post = await getPostBasics(postId);
  const allowed =
    !!post &&
    (can(actor, "analytics.post.any") ||
      (can(actor, "analytics.post.own") && !!actor.authorId && actor.authorId === post.authorId));
  if (!post || !allowed) throw errors.notFound("Post not found.");

  const prev = previousRange(range);
  const dims: Dimension[] = ["post", "category", "site"];
  const [cur, before] = await Promise.all([
    loadRange(range, dims),
    loadRange(prev, ["post"], { dim: "post", keys: [postId] }),
  ]);
  const mine = totalsFor(cur, "post", postId);
  const site = totalsFor(cur, "site", "");
  const postCount = ranked(cur, "post", 10_000).filter((r) => r.m.articleViews > 0);
  const avgPostViews = postCount.length ? postCount.reduce((s, r) => s + r.m.articleViews, 0) / postCount.length : 0;
  const category = post.categoryId ? totalsFor(cur, "category", post.categoryId) : null;
  return {
    post: { id: post.id, title: post.title, slug: post.slug, published: post.published },
    range: {
      from: range.from.toISOString().slice(0, 10),
      to: new Date(range.toExclusive.getTime() - DAY_MS).toISOString().slice(0, 10),
    },
    incomplete: cur.incomplete,
    totals: toTotals(mine),
    previous: toTotals(totalsFor(before, "post", postId)),
    daily: seriesFor(cur, range, "post", postId),
    comparison: {
      siteAvgPostViews: Math.round(avgPostViews),
      siteAvgEngagedSec: site.articleViews ? Math.round(site.engagedMs / site.articleViews / 1000) : null,
      siteCompletionRate: site.articleViews ? site.completions / site.articleViews : null,
      categoryAvgEngagedSec: category?.articleViews
        ? Math.round(category.engagedMs / category.articleViews / 1000)
        : null,
      categoryCompletionRate: category?.articleViews ? category.completions / category.articleViews : null,
    },
  };
}

/** Author analytics: yourself with `analytics.author.own`, anyone with `analytics.author.any`. */
export async function getAuthorReport(actor: Actor, authorId: string, range: Range): Promise<AuthorReport> {
  const allowed =
    can(actor, "analytics.author.any") ||
    (can(actor, "analytics.author.own") && !!actor.authorId && actor.authorId === authorId);
  if (!allowed) throw errors.notFound("Author not found.");
  const prev = previousRange(range);
  const [cur, before] = await Promise.all([
    loadRange(range, ["author", "post"]),
    loadRange(prev, ["author"], { dim: "author", keys: [authorId] }),
  ]);
  const ids = new Set(await listPostIdsByAuthor(authorId));
  const top = ranked(cur, "post", 10_000)
    .filter((r) => ids.has(r.key))
    .slice(0, 10);
  const titles = await listPostBasics(top.map((t) => t.key));
  return {
    range: {
      from: range.from.toISOString().slice(0, 10),
      to: new Date(range.toExclusive.getTime() - DAY_MS).toISOString().slice(0, 10),
    },
    incomplete: cur.incomplete,
    totals: toTotals(totalsFor(cur, "author", authorId)),
    previous: toTotals(totalsFor(before, "author", authorId)),
    daily: seriesFor(cur, range, "author", authorId),
    posts: top.map((p) => {
      const b = titles.get(p.key);
      return { ...rank(p.key, p.m, b?.title ?? "(removed post)"), href: b ? `/admin/analytics/posts/${b.id}` : null };
    }),
  };
}

/** The last 30 minutes, straight from raw events (small window, indexed on `ts`). */
export async function getRealtime(actor: Actor, now = new Date()): Promise<RealtimeReport> {
  requireSite(actor);
  const since = new Date(now.getTime() - 30 * 60_000);
  const recent = new Date(now.getTime() - 5 * 60_000);
  const events = await AnalyticsEvents()
    .find(
      { ts: { $gte: since }, type: { $in: ["page_view", "engagement"] }, channel: { $ne: "server" } },
      { ts: 1, vid: 1, path: 1, type: 1 },
    )
    .lean<{ ts: Date; vid: string; path: string; type: string }[]>();
  const active = new Set(events.filter((e) => e.ts >= recent).map((e) => e.vid));
  const perMinute = new Array<number>(30).fill(0);
  const pages = new Map<string, number>();
  for (const e of events) {
    if (e.type !== "page_view") continue;
    const idx = 29 - Math.min(29, Math.floor((now.getTime() - e.ts.getTime()) / 60_000));
    perMinute[idx] = (perMinute[idx] ?? 0) + 1;
    pages.set(e.path, (pages.get(e.path) ?? 0) + 1);
  }
  return {
    activeVisitors: active.size,
    pageviews: events.filter((e) => e.type === "page_view").length,
    perMinute,
    topPages: [...pages.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([path, views]) => ({ path, views })),
  };
}
