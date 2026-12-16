import { BarChart3, KeyRound, UserRound } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { DailyColumnChart } from "@/components/shared/charts/daily-column-chart";
import { DateRangePicker } from "@/components/shared/date-range-picker";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatIsoDay, previousRange, resolveDayRange } from "@/lib/date-range";
import { formatNumber } from "@/lib/format";
import { flattenSearchParams } from "@/lib/search-params";
import { countAuditEvents } from "@/modules/audit";
import { countPostsByStatus, readsAllPosts } from "@/modules/posts";
import { can } from "@/modules/rbac";
import { getUserStats } from "@/modules/users";
import { requireAdminPage } from "./_lib/guard";

export const metadata: Metadata = { title: "Overview" };

export default async function OverviewPage({ searchParams }: PageProps<"/admin">) {
  const { actor, user } = await requireAdminPage();
  const params = flattenSearchParams(await searchParams);
  const range = resolveDayRange(params, new Date());
  const previous = previousRange(range);
  const periodLabel = `previous ${range.days} days`;

  const canUsers = can(actor, "user.read");
  const canAudit = can(actor, "audit.read");
  const seesAllPosts = readsAllPosts(actor);
  const canPosts = seesAllPosts || can(actor, "post.read.own");
  const [stats, auditEvents, postCounts] = await Promise.all([
    canUsers ? getUserStats(actor, range, previous) : null,
    canAudit ? countAuditEvents(actor, range) : null,
    canPosts ? countPostsByStatus(actor) : null,
  ]);
  const hasRangeData = canUsers || canAudit;

  return (
    <>
      <PageHeader
        title="Overview"
        description={`Welcome back, ${user.name}.`}
        actions={
          hasRangeData && (
            <DateRangePicker from={formatIsoDay(range.from)} to={formatIsoDay(range.to)} params={params} />
          )
        }
      />

      {postCounts && (
        <section aria-labelledby="content-heading" className="flex flex-col gap-3">
          <h2 id="content-heading" className="text-sm font-medium text-muted-foreground">
            {seesAllPosts ? "Content" : "Your posts"}
          </h2>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Published"
              value={postCounts.published}
              footer={<PostsLink status="published">View published posts</PostsLink>}
            />
            <StatCard
              label="Pending review"
              value={postCounts.pending_review}
              footer={<PostsLink status="pending_review">Open the review queue</PostsLink>}
            />
            <StatCard
              label="Scheduled"
              value={postCounts.scheduled}
              footer={<PostsLink status="scheduled">View scheduled posts</PostsLink>}
            />
            <StatCard
              label="Drafts"
              value={postCounts.draft + postCounts.rejected}
              footer={
                postCounts.rejected > 0 ? (
                  <PostsLink status="rejected">{`${formatNumber(postCounts.rejected)} with changes requested`}</PostsLink>
                ) : (
                  <PostsLink status="draft">View drafts</PostsLink>
                )
              }
            />
          </div>
        </section>
      )}

      {hasRangeData && (
        <section aria-label="Key figures" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {stats && (
            <>
              <StatCard
                label="Users"
                value={stats.total}
                footer={stats.suspended > 0 ? `${formatNumber(stats.suspended)} suspended` : "None suspended"}
              />
              <StatCard
                label="New users"
                value={stats.newInRange}
                delta={{ current: stats.newInRange, previous: stats.newInPreviousRange, periodLabel }}
              />
              <StatCard label="Active sessions" value={stats.activeSessions} footer="Signed-in devices right now" />
            </>
          )}
          {auditEvents !== null && (
            <StatCard
              label="Audit events"
              value={auditEvents}
              footer={
                <Link href="/admin/audit-log" className="underline-offset-4 hover:underline">
                  Open the audit log
                </Link>
              }
            />
          )}
        </section>
      )}

      {stats && (
        <Card>
          <CardHeader>
            <CardTitle as="h2">Sign-ups per day</CardTitle>
            <CardDescription>
              {formatNumber(stats.newInRange)} new accounts in the selected {range.days} days (UTC).
            </CardDescription>
          </CardHeader>
          <CardContent>
            {stats.newInRange === 0 ? (
              <EmptyState
                title="No sign-ups in this period"
                description="Pick a longer range to see earlier sign-ups."
              />
            ) : (
              <DailyColumnChart
                data={stats.signupsByDay}
                seriesLabel="Sign-ups"
                caption={`New accounts per day from ${formatIsoDay(range.from)} to ${formatIsoDay(range.to)}`}
              />
            )}
          </CardContent>
        </Card>
      )}

      {can(actor, "analytics.site") && (
        <Card>
          <CardHeader>
            <CardTitle as="h2">Site traffic</CardTitle>
            <CardDescription>Views, visitors and sources.</CardDescription>
          </CardHeader>
          <CardContent>
            <EmptyState
              icon={BarChart3}
              title="No traffic data yet"
              description="Traffic analytics are not collecting on this site yet, so there is nothing to show."
            />
          </CardContent>
        </Card>
      )}

      {!hasRangeData && (
        <Card>
          <CardHeader>
            <CardTitle as="h2">Your account</CardTitle>
            <CardDescription>Manage your profile and sign-in security.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            <Button variant="outline" asChild>
              <Link href="/account">
                <UserRound aria-hidden />
                Profile
              </Link>
            </Button>
            <Button variant="outline" asChild>
              <Link href="/account/security">
                <KeyRound aria-hidden />
                Password &amp; sessions
              </Link>
            </Button>
          </CardContent>
        </Card>
      )}
    </>
  );
}

function PostsLink({ status, children }: { status: string; children: string }) {
  return (
    <Link href={`/admin/posts?status=${status}`} className="underline-offset-4 hover:underline">
      {children}
    </Link>
  );
}
