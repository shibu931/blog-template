import { Download } from "lucide-react";
import type { Metadata } from "next";
import { DateRangePicker } from "@/components/shared/date-range-picker";
import { PageHeader } from "@/components/shared/page-header";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { formatIsoDay, resolveDayRange } from "@/lib/date-range";
import { flattenSearchParams } from "@/lib/search-params";
import { getSiteReport } from "@/modules/analytics";
import { Kpis, RankedTable, TrafficChart } from "@/modules/analytics/components/report-parts";
import { RealtimePanel } from "@/modules/analytics/components/realtime-panel";
import { requireAdminPage } from "../_lib/guard";

export const metadata: Metadata = { title: "Analytics" };

export default async function AnalyticsPage({ searchParams }: PageProps<"/admin/analytics">) {
  const { actor } = await requireAdminPage("analytics.site");
  const params = flattenSearchParams(await searchParams);
  const range = resolveDayRange(params, new Date());
  const report = await getSiteReport(actor, range);
  const from = formatIsoDay(range.from);
  const to = formatIsoDay(range.to);
  const empty = report.totals.pageviews === 0 && report.previous.pageviews === 0;

  return (
    <>
      <PageHeader
        title="Analytics"
        description="First-party, cookie-free traffic. Bots and visitors who send Do Not Track are not counted."
        actions={
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" asChild>
              <a href={`/api/export/analytics?report=posts&from=${from}&to=${to}`} download>
                <Download aria-hidden /> Export CSV
              </a>
            </Button>
            <DateRangePicker from={from} to={to} params={params} />
          </div>
        }
      />
      {report.incomplete && (
        <Alert>
          <AlertDescription>
            Some older days are not summarised yet (the daily job has not reached them), so totals may be incomplete.
          </AlertDescription>
        </Alert>
      )}
      <RealtimePanel />
      {empty ? (
        <p className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">
          No visits recorded in this period yet. Page views appear here as soon as readers open your site.
        </p>
      ) : (
        <>
          <Kpis totals={report.totals} previous={report.previous} periodLabel={`previous ${range.days} days`} />
          <TrafficChart daily={report.daily} />
          <RankedTable title="Top posts" rows={report.posts} first="Post" article />
          <div className="grid gap-6 xl:grid-cols-2">
            <RankedTable title="Channels" description="How visitors arrive." rows={report.sources} first="Channel" />
            <RankedTable title="Referrers" rows={report.referrers} first="Site" />
            <RankedTable title="Campaigns" description="From utm_campaign." rows={report.campaigns} first="Campaign" />
            <RankedTable title="Devices" rows={report.devices} first="Device" />
            <RankedTable
              title="Countries"
              description="Where the host reports it."
              rows={report.countries}
              first="Country"
            />
            <section className="rounded-xl border p-6">
              <h2 className="mb-3 font-semibold">Searches on your site</h2>
              {report.searches.length === 0 ? (
                <p className="text-sm text-muted-foreground">No searches in this period.</p>
              ) : (
                <ul className="flex flex-col gap-1 text-sm">
                  {report.searches.map((s) => (
                    <li key={s.query} className="flex justify-between gap-4">
                      <span className="truncate">{s.query}</span>
                      <span className="text-muted-foreground tabular-nums">{s.count}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </>
      )}
    </>
  );
}
