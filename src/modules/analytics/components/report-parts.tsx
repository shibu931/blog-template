import Link from "next/link";
import { DailyColumnChart } from "@/components/shared/charts/daily-column-chart";
import { StatCard } from "@/components/shared/stat-card";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatNumber } from "@/lib/format";
import type { DailyPoint, RankedRow, TotalsDTO } from "../shared";

const pct = (v: number | null) => (v === null ? "—" : `${Math.round(v * 100)}%`);
const sec = (v: number | null) => (v === null ? "—" : v >= 60 ? `${Math.floor(v / 60)}m ${v % 60}s` : `${v}s`);

/** The headline numbers, each compared with the previous period. */
export function Kpis({
  totals,
  previous,
  periodLabel,
}: {
  totals: TotalsDTO;
  previous: TotalsDTO;
  periodLabel: string;
}) {
  const d = (cur: number, prev: number) => ({ current: cur, previous: prev, periodLabel });
  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Page views" value={totals.pageviews} delta={d(totals.pageviews, previous.pageviews)} />
        <StatCard
          label="Article views"
          value={totals.articleViews}
          delta={d(totals.articleViews, previous.articleViews)}
          footer="Once per visitor session and post per 30 minutes"
        />
        <StatCard
          label="Daily unique visitors"
          value={totals.visitors}
          delta={d(totals.visitors, previous.visitors)}
          footer="Summed per day: ids rotate daily"
        />
        <StatCard label="Sessions" value={totals.sessions} delta={d(totals.sessions, previous.sessions)} />
      </div>
      <dl className="grid gap-4 text-sm sm:grid-cols-2 xl:grid-cols-4">
        <Metric label="Engaged sessions" value={pct(totals.engagedRate)} hint="10 s engaged, 2+ pages, or an action" />
        <Metric label="Bounce rate" value={pct(totals.bounceRate)} hint="One page and under 10 s engaged" />
        <Metric
          label="Avg. engaged time per article view"
          value={sec(totals.avgEngagedSec)}
          hint="Active reading time only"
        />
        <Metric
          label="Completion rate"
          value={pct(totals.completionRate)}
          hint="90% scrolled and enough reading time"
        />
        <Metric
          label="Scroll depth reached"
          value={`${formatNumber(totals.scroll[25])} · ${formatNumber(totals.scroll[50])} · ${formatNumber(totals.scroll[75])} · ${formatNumber(totals.scroll[100])}`}
          hint="Views reaching 25 · 50 · 75 · 100%"
        />
        <Metric
          label="Clicks out / within the site"
          value={`${formatNumber(totals.clicks.external)} / ${formatNumber(totals.clicks.internal)}`}
          hint="External links / internal links"
        />
        <Metric label="Shares" value={formatNumber(totals.shares)} hint="Share and copy-link clicks" />
        <Metric
          label="Comments · likes · saves"
          value={`${formatNumber(totals.comments)} · ${formatNumber(totals.likes)} · ${formatNumber(totals.bookmarks)}`}
          hint="Recorded when they happen"
        />
      </dl>
    </div>
  );
}

function Metric({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="rounded-lg border p-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-xl font-semibold tracking-tight">{value}</dd>
      <p className="text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}

export function TrafficChart({ daily }: { daily: DailyPoint[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">Page views per day</CardTitle>
        <CardDescription>Days are UTC.</CardDescription>
      </CardHeader>
      <CardContent>
        <DailyColumnChart
          data={daily.map((d) => ({ day: d.day, count: d.pageviews }))}
          seriesLabel="Page views"
          caption="Page views per day"
        />
      </CardContent>
    </Card>
  );
}

export function RankedTable({
  title,
  description,
  rows,
  first,
  article = false,
}: {
  title: string;
  description?: string;
  rows: RankedRow[];
  first: string;
  /** Show article metrics (views, reading time, completion) instead of traffic metrics. */
  article?: boolean;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">No data in this period.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className="py-2 pr-4 font-medium">{first}</th>
                  <th className="px-2 text-right font-medium">{article ? "Views" : "Page views"}</th>
                  <th className="px-2 text-right font-medium">Visitors</th>
                  {article ? (
                    <>
                      <th className="px-2 text-right font-medium">Avg. time</th>
                      <th className="px-2 text-right font-medium">Completed</th>
                      <th className="px-2 text-right font-medium">Actions</th>
                    </>
                  ) : (
                    <>
                      <th className="px-2 text-right font-medium">Sessions</th>
                      <th className="px-2 text-right font-medium">Engaged</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.key} className="border-b last:border-0">
                    <td className="max-w-64 truncate py-2 pr-4">
                      {r.href ? (
                        <Link href={r.href} className="hover:underline">
                          {r.label}
                        </Link>
                      ) : (
                        r.label
                      )}
                    </td>
                    <td className="px-2 text-right tabular-nums">
                      {formatNumber(article ? r.articleViews : r.pageviews)}
                    </td>
                    <td className="px-2 text-right tabular-nums">{formatNumber(r.visitors)}</td>
                    {article ? (
                      <>
                        <td className="px-2 text-right tabular-nums">{sec(r.avgEngagedSec)}</td>
                        <td className="px-2 text-right tabular-nums">{pct(r.completionRate)}</td>
                        <td className="px-2 text-right tabular-nums">{formatNumber(r.engagements)}</td>
                      </>
                    ) : (
                      <>
                        <td className="px-2 text-right tabular-nums">{formatNumber(r.sessions)}</td>
                        <td className="px-2 text-right tabular-nums">{pct(r.engagedRate)}</td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export { pct, sec };
