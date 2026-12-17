import { connection } from "next/server";
import { z } from "zod";
import { resolveDayRange } from "@/lib/date-range";
import { getSiteReport } from "@/modules/analytics";
import { getAuth } from "@/modules/auth";
import { can } from "@/modules/rbac";
import { errors, toHttpResponse } from "@/server/errors";
import { enforceRateLimit } from "@/server/rate-limit";

/** CSV export of the site report. Needs `analytics.site`; 20 exports per hour per user. */
const querySchema = z.object({
  report: z.enum(["posts", "daily", "channels", "referrers", "campaigns", "countries"]).default("posts"),
  from: z.string().optional(),
  to: z.string().optional(),
});

/** Cells that start with = + - @ would run as formulas in spreadsheets. */
function cell(value: string | number | null): string {
  if (value === null) return "";
  const text = String(value);
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export async function GET(request: Request) {
  await connection();
  try {
    const auth = await getAuth();
    if (!auth) throw errors.unauthenticated();
    if (!can(auth.actor, "analytics.site")) throw errors.forbidden();
    await enforceRateLimit(`export:analytics:${auth.actor.userId}`, { limit: 20, windowMs: 3_600_000 });
    const url = new URL(request.url);
    const query = querySchema.parse(Object.fromEntries(url.searchParams));
    const range = resolveDayRange(query, new Date());
    const report = await getSiteReport(auth.actor, range);

    const header = [
      "name",
      "page_views",
      "article_views",
      "visitors",
      "sessions",
      "engaged_rate",
      "avg_engaged_seconds",
      "completion_rate",
    ];
    const lines: (string | number | null)[][] = [];
    if (query.report === "daily") {
      lines.push([
        "day",
        "page_views",
        "article_views",
        "visitors",
        "sessions",
        "engaged_rate",
        "avg_engaged_seconds",
        "completion_rate",
      ]);
      for (const d of report.daily) {
        lines.push([
          d.day,
          d.pageviews,
          d.articleViews,
          d.visitors,
          d.sessions,
          d.engagedRate,
          d.avgEngagedSec,
          d.completionRate,
        ]);
      }
    } else {
      const rows = {
        posts: report.posts,
        channels: report.sources,
        referrers: report.referrers,
        campaigns: report.campaigns,
        countries: report.countries,
      }[query.report];
      lines.push(header);
      for (const r of rows) {
        lines.push([
          r.label,
          r.pageviews,
          r.articleViews,
          r.visitors,
          r.sessions,
          r.engagedRate,
          r.avgEngagedSec,
          r.completionRate,
        ]);
      }
    }
    const body = lines.map((l) => l.map(cell).join(",")).join("\r\n") + "\r\n";
    return new Response(body, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="analytics-${query.report}-${report.range.from}_${report.range.to}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return toHttpResponse(err);
  }
}
