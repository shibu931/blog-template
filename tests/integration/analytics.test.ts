import { beforeEach, describe, expect, it } from "vitest";
import {
  AnalyticsAggregates,
  AnalyticsEvents,
  AnalyticsSessions,
  getPostReport,
  getRealtime,
  getSiteReport,
  ingestEvents,
  recordServerEvent,
  rollupDay,
  rollupRecentDays,
  type CollectContext,
} from "@/modules/analytics";
import { ensureAuthorForUser } from "@/modules/authors";
import { applyTransition, createPost } from "@/modules/posts";
import type { Actor } from "@/modules/rbac";
import { invalidateSettingsCache, updateSettings } from "@/modules/settings";
import { resetDatabases } from "../support/db";
import { makeActor, setupRbac } from "../support/factories";

const DAY = 86_400_000;

async function writer(role: string): Promise<Actor> {
  const { user, actor } = await makeActor(role);
  const author = await ensureAuthorForUser(user.id);
  return { ...actor, authorId: author.id };
}

const ctx = (over: Partial<CollectContext> = {}): CollectContext => ({
  sid: "session-aaaa-1111",
  vid: "visitor-1",
  device: { type: "desktop", browser: "Chrome", os: "Windows" },
  country: "US",
  ownHost: "localhost:3000",
  now: new Date(),
  ...over,
});

const view = (id: string, path = "/content/hello", extra: object = {}) => ({
  id,
  type: "page_view" as const,
  path,
  ...extra,
});

describe("analytics", () => {
  let admin: Actor;
  let postId: string;
  let range: { from: Date; toExclusive: Date };

  beforeEach(async () => {
    await resetDatabases();
    await setupRbac();
    invalidateSettingsCache();
    admin = await writer("admin");
    const created = await createPost(admin, { title: "Hello", body: "Hello world body." });
    postId = created.id;
    await applyTransition(admin, { id: postId, action: "publish" });
    const today = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate()));
    range = { from: new Date(today.getTime() - 6 * DAY), toExclusive: new Date(today.getTime() + DAY) };
  });

  it("does not double-count retried or repeated events", async () => {
    const batch = [
      view("evt-00000001"),
      { id: "evt-00000002", type: "engagement" as const, path: "/content/hello", activeMs: 4000 },
    ];
    expect((await ingestEvents(batch, ctx())).stored).toBe(3); // page_view + article_view + engagement
    // The same beacon delivered again stores nothing.
    expect((await ingestEvents(batch, ctx())).stored).toBe(0);
    // A reload (new event id) in the same session within 30 minutes is a page view but not a new article view.
    expect((await ingestEvents([view("evt-00000003")], ctx())).stored).toBe(1);
    const types = (await AnalyticsEvents().find().lean<{ type: string }[]>()).map((e) => e.type).sort();
    expect(types).toEqual(["article_view", "engagement", "page_view", "page_view"]);
    const session = await AnalyticsSessions()
      .findOne({ sid: "session-aaaa-1111" })
      .lean<{ pageviews: number; engagedMs: number }>();
    expect(session).toMatchObject({ pageviews: 2, engagedMs: 4000 });

    // Another session counts again.
    await ingestEvents([view("evt-00000009")], ctx({ sid: "session-bbbb-2222", vid: "visitor-2" }));
    const report = await getSiteReport(admin, range);
    expect(report.totals).toMatchObject({ pageviews: 3, articleViews: 2, sessions: 2, visitors: 2 });
  });

  it("attributes views to the post, author and sources; never stores query strings", async () => {
    await ingestEvents(
      [
        view("evt-00000001", "/content/hello?token=secret#x", {
          ref: "www.google.com",
          utm: { campaign: "spring", medium: "email" },
        }),
      ],
      ctx(),
    );
    const event = await AnalyticsEvents()
      .findOne({ type: "article_view" })
      .lean<{ path: string; postId: unknown; channel: string; utm: { campaign: string } }>();
    expect(event?.path).toBe("/content/hello");
    expect(String(event?.postId)).toBe(postId);
    expect(event?.channel).toBe("email");
    const report = await getSiteReport(admin, range);
    expect(report.posts[0]).toMatchObject({ key: postId, label: "Hello", articleViews: 1 });
    expect(report.campaigns.map((c) => c.key)).toEqual(["spring"]);
    expect(report.sources.map((c) => c.key)).toEqual(["email"]);
    expect(JSON.stringify(await AnalyticsEvents().find().lean())).not.toContain("secret");
  });

  it("ignores posts that are not public and engagement outside articles", async () => {
    const draft = await createPost(admin, { title: "Secret draft", body: "Hidden." });
    expect(draft.id).toBeTruthy();
    await ingestEvents(
      [{ id: "evt-00000001", type: "engagement", path: "/content/secret-draft", activeMs: 1000 }],
      ctx(),
    );
    await ingestEvents([{ id: "evt-00000002", type: "engagement", path: "/about", activeMs: 1000 }], ctx());
    expect(await AnalyticsEvents().countDocuments({ type: "engagement" })).toBe(0);
  });

  it("is idempotent: rolling a day up twice gives the same numbers", async () => {
    await ingestEvents(
      [view("evt-00000001"), { id: "evt-00000002", type: "scroll_depth", path: "/content/hello", depth: 50 }],
      ctx(),
    );
    const day = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate()));
    await rollupDay(day);
    const first = await AnalyticsAggregates().countDocuments();
    await rollupDay(day);
    expect(await AnalyticsAggregates().countDocuments()).toBe(first);
    const report = await getSiteReport(admin, range);
    expect(report.totals).toMatchObject({ pageviews: 1, articleViews: 1, scroll: { 50: 1 } });
  });

  it("reports the same numbers from stored roll-ups as from on-demand computation", async () => {
    const yesterday = new Date(Date.now() - DAY);
    await ingestEvents([view("evt-00000001")], ctx({ now: yesterday }));
    const before = await getSiteReport(admin, range);
    await rollupRecentDays();
    expect(await AnalyticsAggregates().countDocuments({ dim: "site" })).toBeGreaterThan(0);
    const after = await getSiteReport(admin, range);
    expect(after.totals).toEqual(before.totals);
    expect(after.daily).toEqual(before.daily);
  });

  it("derives bounce and engagement from sessions", async () => {
    await ingestEvents([view("evt-00000001")], ctx({ sid: "session-bounce-1" }));
    await ingestEvents(
      [view("evt-00000002"), view("evt-00000003", "/content")],
      ctx({ sid: "session-engaged-1", vid: "v2" }),
    );
    const report = await getSiteReport(admin, range);
    expect(report.totals).toMatchObject({ sessions: 2, bounceRate: 0.5, engagedRate: 0.5 });
  });

  it("records server-side events only for public posts", async () => {
    await recordServerEvent("like", postId);
    await recordServerEvent("comment", "a".repeat(24));
    expect(await AnalyticsEvents().countDocuments({ type: "like" })).toBe(1);
    expect(await AnalyticsEvents().countDocuments({ type: "comment" })).toBe(0);
    expect((await getSiteReport(admin, range)).totals.likes).toBe(1);
  });

  it("collects nothing when switched off", async () => {
    await updateSettings(admin, "analytics", { enabled: false });
    expect((await ingestEvents([view("evt-00000001")], ctx())).stored).toBe(0);
  });

  it("shows analytics only to people with the permission, and authors only their own posts", async () => {
    await ingestEvents([view("evt-00000001")], ctx());
    const reader = (await makeActor("user")).actor;
    const author = await writer("author");
    const other = await writer("author");
    await expect(getSiteReport(reader, range)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(getSiteReport(author, range)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(getRealtime(author)).rejects.toMatchObject({ code: "FORBIDDEN" });

    const own = await createPost(author, { title: "Mine", body: "My words here." });
    expect((await getPostReport(author, own.id, range)).post.title).toBe("Mine");
    await expect(getPostReport(other, own.id, range)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(getPostReport(author, postId, range)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect((await getPostReport(admin, postId, range)).totals.articleViews).toBe(1);
  });

  it("reports live visitors for the last 30 minutes", async () => {
    await ingestEvents([view("evt-00000001")], ctx());
    await ingestEvents(
      [view("evt-00000002")],
      ctx({ sid: "session-old-0001", vid: "old", now: new Date(Date.now() - 3_600_000) }),
    );
    const live = await getRealtime(admin);
    expect(live).toMatchObject({ activeVisitors: 1, pageviews: 1 });
    expect(live.perMinute).toHaveLength(30);
  });
});
