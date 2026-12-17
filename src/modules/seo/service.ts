import "server-only";
import { env } from "@/env";
import { getCategoryByPath } from "@/modules/categories";
import { getPublicAuthorBySlug } from "@/modules/authors";
import { listLivePostsForSeo, livePostSlugs, type SeoPostFacts } from "@/modules/posts";
import { can, type Actor } from "@/modules/rbac";
import { findRedirect, isReserved } from "@/modules/redirects";
import { getTagBySlug } from "@/modules/tags";
import { errors } from "@/server/errors";
import { enqueueJob } from "@/server/jobs/queue";
import { evaluateHealth, healthScore, internalPath, rankLinkSuggestions, type HealthIssue } from "./health";
import { checkExternalUrl } from "./linkcheck";
import { SeoLinkChecks } from "./model";

const MAX_EXTERNAL_PER_RUN = 150;

export interface HealthRow {
  id: string;
  title: string;
  path: string;
  score: number;
  issues: HealthIssue[];
  suggestions: { id: string; title: string; path: string }[];
}

export interface HealthReport {
  generatedAt: string;
  total: number;
  averageScore: number;
  counts: { error: number; warning: number; info: number };
  rows: HealthRow[];
  lastLinkCheck: string | null;
}

function guard(actor: Actor): void {
  if (!can(actor, "seo.manage")) throw errors.forbidden();
}

const keyPath = (p: string) => p.toLowerCase();

/** Inbound/outbound internal link graph between live posts. */
function linkGraph(posts: SeoPostFacts[], baseUrl: string) {
  const byPath = new Map(posts.map((p) => [keyPath(p.path), p.id]));
  const inbound = new Map<string, Set<string>>();
  const outbound = new Map<string, Set<string>>();
  for (const p of posts) {
    for (const href of p.hrefs) {
      const path = internalPath(href, baseUrl);
      if (!path) continue;
      const target = byPath.get(keyPath(path));
      if (!target || target === p.id) continue;
      (inbound.get(target) ?? inbound.set(target, new Set()).get(target)!).add(p.id);
      (outbound.get(p.id) ?? outbound.set(p.id, new Set()).get(p.id)!).add(target);
    }
  }
  return { inbound, outbound };
}

export async function getHealthReport(actor: Actor): Promise<HealthReport> {
  guard(actor);
  const posts = await listLivePostsForSeo();
  const { inbound } = linkGraph(posts, env().APP_URL);
  const broken = await SeoLinkChecks().aggregate<{ _id: string; n: number }>([
    { $match: { ok: false } },
    { $unwind: "$postIds" },
    { $group: { _id: { $toString: "$postIds" }, n: { $sum: 1 } } },
  ]);
  const brokenBy = new Map(broken.map((b) => [b._id, b.n]));
  const titleCounts = new Map<string, number>();
  for (const p of posts) {
    const t = (p.seoTitle || p.title).trim().toLowerCase();
    titleCounts.set(t, (titleCounts.get(t) ?? 0) + 1);
  }
  const candidates = posts.filter((p) => p.visibility === "public" && !p.noindex);
  const counts = { error: 0, warning: 0, info: 0 };
  const rows: HealthRow[] = posts.map((p) => {
    const internalLinks = p.hrefs.filter((h) => internalPath(h, env().APP_URL) !== null).length;
    const issues = evaluateHealth({
      title: p.title,
      excerpt: p.excerpt,
      seoTitle: p.seoTitle,
      seoDescription: p.seoDescription,
      noindex: p.noindex,
      visibility: p.visibility,
      wordCount: p.wordCount,
      hasFeaturedImage: p.hasFeaturedImage,
      featuredAlt: p.featuredAlt,
      internalLinks,
      inboundLinks: inbound.get(p.id)?.size ?? 0,
      brokenLinks: brokenBy.get(p.id) ?? 0,
      duplicateTitleCount: (titleCounts.get((p.seoTitle || p.title).trim().toLowerCase()) ?? 1) - 1,
    });
    for (const i of issues) counts[i.severity]++;
    const needsLinks = issues.some((i) => i.code === "no-internal-links" || i.code === "orphan");
    const linked = new Set(p.hrefs.flatMap((h) => internalPath(h, env().APP_URL) ?? []).map(keyPath));
    const suggestions = needsLinks
      ? rankLinkSuggestions({ ...p, alreadyLinked: linked }, candidates, 3).map(({ id, title, path }) => ({
          id,
          title,
          path,
        }))
      : [];
    return { id: p.id, title: p.title, path: p.path, score: healthScore(issues), issues, suggestions };
  });
  rows.sort((a, b) => a.score - b.score || a.title.localeCompare(b.title));
  const last = await SeoLinkChecks().findOne({ kind: "run" }, { checkedAt: 1 }).lean<{ checkedAt: Date }>();
  return {
    generatedAt: new Date().toISOString(),
    total: rows.length,
    averageScore: rows.length ? Math.round(rows.reduce((n, r) => n + r.score, 0) / rows.length) : 100,
    counts,
    rows,
    lastLinkCheck: last?.checkedAt.toISOString() ?? null,
  };
}

export interface BrokenLinkDTO {
  url: string;
  kind: "internal" | "external";
  status: number | null;
  detail: string;
  posts: { id: string; title: string; path: string }[];
}

export async function listBrokenLinks(actor: Actor): Promise<BrokenLinkDTO[]> {
  guard(actor);
  const rows = await SeoLinkChecks().find({ ok: false }).sort({ checkedAt: -1 }).limit(200).lean<
    {
      url: string;
      kind: "internal" | "external";
      status: number | null;
      detail: string;
      postIds: { toString(): string }[];
    }[]
  >();
  const posts = await listLivePostsForSeo();
  const byId = new Map(posts.map((p) => [p.id, p]));
  return rows.map((r) => ({
    url: r.url,
    kind: r.kind,
    status: r.status,
    detail: r.detail,
    posts: r.postIds.flatMap((id) => {
      const p = byId.get(id.toString());
      return p ? [{ id: p.id, title: p.title, path: p.path }] : [];
    }),
  }));
}

/** Whether an internal path resolves to something on this site. */
async function internalExists(path: string, liveSlugs: Set<string>): Promise<boolean> {
  if (path === "/" || path === "/content" || path === "/search" || isReserved(path)) return true;
  const content = path.match(/^\/content\/([^/]+)$/);
  if (content) return liveSlugs.has(decodeURIComponent(content[1]!)) || !!(await findRedirect(path));
  const category = path.match(/^\/category\/(.+)$/);
  if (category) return !!(await getCategoryByPath(category[1]!)) || !!(await findRedirect(path));
  const tag = path.match(/^\/tag\/([^/]+)$/);
  if (tag) return !!(await getTagBySlug(tag[1]!));
  const author = path.match(/^\/author\/([^/]+)$/);
  if (author) return !!(await getPublicAuthorBySlug(author[1]!));
  return !!(await findRedirect(path));
}

/** Checks every link in every live post. Idempotent; results replace the previous run. */
export async function runLinkCheck(): Promise<{ checked: number; broken: number }> {
  const baseUrl = env().APP_URL;
  const posts = await listLivePostsForSeo();
  const urls = new Map<string, Set<string>>();
  for (const p of posts) {
    for (const raw of p.hrefs) {
      const href = raw.trim();
      if (!href || href.startsWith("#") || /^(mailto|tel|sms|javascript):/i.test(href)) continue;
      (urls.get(href) ?? urls.set(href, new Set()).get(href)!).add(p.id);
    }
  }
  const liveSlugs = await livePostSlugs(
    [...urls.keys()].flatMap((h) => {
      const m = internalPath(h, baseUrl)?.match(/^\/content\/([^/]+)$/);
      return m ? [decodeURIComponent(m[1]!)] : [];
    }),
  );
  const now = new Date();
  let externalBudget = MAX_EXTERNAL_PER_RUN;
  const results: {
    url: string;
    kind: "internal" | "external";
    ok: boolean;
    status: number | null;
    detail: string;
    postIds: string[];
  }[] = [];
  for (const [url, ids] of urls) {
    const path = internalPath(url, baseUrl);
    if (path !== null) {
      const ok = await internalExists(path, liveSlugs);
      results.push({
        url,
        kind: "internal",
        ok,
        status: null,
        detail: ok ? "" : "No page or redirect at this address.",
        postIds: [...ids],
      });
    } else if (externalBudget > 0) {
      externalBudget--;
      const r = await checkExternalUrl(url);
      results.push({ url, kind: "external", ok: r.ok, status: r.status, detail: r.detail, postIds: [...ids] });
    }
  }
  if (results.length > 0) {
    await SeoLinkChecks().bulkWrite(
      results.map((r) => ({
        updateOne: {
          filter: { url: r.url.slice(0, 2048) },
          update: { $set: { ...r, url: r.url.slice(0, 2048), checkedAt: now } },
          upsert: true,
        },
      })),
    );
  }
  // Links that are no longer in any post are history, not findings.
  await SeoLinkChecks().deleteMany({
    kind: { $ne: "run" },
    url: { $nin: [...urls.keys()].map((u) => u.slice(0, 2048)) },
  });
  await SeoLinkChecks().updateOne(
    { url: "__run__" },
    { $set: { kind: "run", ok: true, status: null, detail: "", postIds: [], checkedAt: new Date() } },
    { upsert: true },
  );
  return { checked: results.length, broken: results.filter((r) => !r.ok).length };
}

const DAY_MS = 24 * 3_600_000;

/** Queues a link check unless one finished within the last 20 hours (cron may tick every few minutes). */
export async function enqueueDailyLinkCheck(): Promise<boolean> {
  const last = await SeoLinkChecks().findOne({ kind: "run" }, { checkedAt: 1 }).lean<{ checkedAt: Date }>();
  if (last && Date.now() - last.checkedAt.getTime() < DAY_MS - 4 * 3_600_000) return false;
  const { deduplicated } = await enqueueJob("seo.checkLinks", {}, { dedupeKey: "seo.checkLinks" });
  return !deduplicated;
}
