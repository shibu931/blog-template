import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DateRangePicker } from "@/components/shared/date-range-picker";
import { PageHeader } from "@/components/shared/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatIsoDay, resolveDayRange } from "@/lib/date-range";
import { flattenSearchParams } from "@/lib/search-params";
import { getPostReport } from "@/modules/analytics";
import { Kpis, pct, sec, TrafficChart } from "@/modules/analytics/components/report-parts";
import { isAppError } from "@/server/errors";
import { requireAdminPage } from "../../../_lib/guard";

export const metadata: Metadata = { title: "Post analytics" };

export default async function PostAnalyticsPage({ params, searchParams }: PageProps<"/admin/analytics/posts/[id]">) {
  const { actor } = await requireAdminPage();
  const { id } = await params;
  const query = flattenSearchParams(await searchParams);
  const range = resolveDayRange(query, new Date());
  const report = await getPostReport(actor, id, range).catch((err) => {
    if (isAppError(err) && err.code === "NOT_FOUND") notFound();
    throw err;
  });
  const c = report.comparison;
  const mineAvg = report.totals.avgEngagedSec;

  return (
    <>
      <PageHeader
        title={report.post.title}
        description={
          <>
            Post analytics ·{" "}
            <Link href={`/admin/posts/${report.post.id}`} className="underline">
              Open in editor
            </Link>
          </>
        }
        actions={<DateRangePicker from={formatIsoDay(range.from)} to={formatIsoDay(range.to)} params={query} />}
      />
      {!report.post.published && report.totals.articleViews === 0 ? (
        <p className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">
          This post is not published, so it has no readers yet.
        </p>
      ) : (
        <>
          <Kpis totals={report.totals} previous={report.previous} periodLabel={`previous ${range.days} days`} />
          <TrafficChart daily={report.daily} />
          <Card>
            <CardHeader>
              <CardTitle as="h2">Compared with the rest of the site</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
              <p>
                Article views: <strong>{report.totals.articleViews}</strong> · site average per post{" "}
                <strong>{c.siteAvgPostViews}</strong>
              </p>
              <p>
                Avg. engaged time: <strong>{sec(mineAvg)}</strong> · site <strong>{sec(c.siteAvgEngagedSec)}</strong>
                {c.categoryAvgEngagedSec !== null && (
                  <>
                    {" "}
                    · category <strong>{sec(c.categoryAvgEngagedSec)}</strong>
                  </>
                )}
              </p>
              <p>
                Completion: <strong>{pct(report.totals.completionRate)}</strong> · site{" "}
                <strong>{pct(c.siteCompletionRate)}</strong>
                {c.categoryCompletionRate !== null && (
                  <>
                    {" "}
                    · category <strong>{pct(c.categoryCompletionRate)}</strong>
                  </>
                )}
              </p>
            </CardContent>
          </Card>
        </>
      )}
    </>
  );
}
