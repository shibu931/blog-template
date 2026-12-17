import { PenLine } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { RelativeTime } from "@/components/shared/relative-time";
import { StatCard } from "@/components/shared/stat-card";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDate } from "@/lib/format";
import { resolveDayRange } from "@/lib/date-range";
import { getAuthorReport } from "@/modules/analytics";
import { Kpis, RankedTable } from "@/modules/analytics/components/report-parts";
import { getOwnAuthorProfile } from "@/modules/authors";
import { can } from "@/modules/rbac";
import { getAuthorPostStats, STATUS_LABELS } from "@/modules/posts";
import { PostStatusBadge } from "@/modules/posts/components/status-badge";
import { requireAdminPage } from "../_lib/guard";

export const metadata: Metadata = { title: "My writing" };

export default async function AuthorDashboardPage() {
  const { actor } = await requireAdminPage("post.create");
  const profile = await getOwnAuthorProfile(actor);
  if (!profile) {
    return <EmptyState icon={PenLine} title="No author profile" description="Your role can't write posts." />;
  }
  const stats = await getAuthorPostStats(actor, profile.id);
  const range = resolveDayRange({}, new Date());
  const traffic = can(actor, "analytics.author.own") ? await getAuthorReport(actor, profile.id, range) : null;
  const inFlight = stats.byStatus.pending_review + stats.byStatus.approved + stats.byStatus.scheduled;

  return (
    <>
      <PageHeader
        title="My writing"
        description="Your posts and audience, from real data."
        actions={
          <Button asChild>
            <Link href="/admin/posts/new">New post</Link>
          </Button>
        }
      />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Published"
          value={stats.byStatus.published}
          footer={stats.lastPublishedAt ? `Latest ${formatDate(stats.lastPublishedAt)}` : "Nothing published yet"}
        />
        <StatCard
          label="Drafts"
          value={stats.byStatus.draft + stats.byStatus.rejected}
          footer="Including posts needing changes"
        />
        <StatCard label="In the pipeline" value={inFlight} footer="Review, approved or scheduled" />
        <StatCard label="Followers" value={profile.followerCount} />
      </div>
      <Card>
        <CardHeader>
          <CardTitle as="h2">Recent posts</CardTitle>
          <CardDescription>
            {stats.total.toLocaleString("en-US")} posts · {stats.words.toLocaleString("en-US")} words in total.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {stats.recent.length === 0 ? (
            <p className="text-sm text-muted-foreground">You haven&apos;t written anything yet.</p>
          ) : (
            <ul className="flex flex-col divide-y">
              {stats.recent.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-4 py-2">
                  <Link href={`/admin/posts/${p.id}`} className="min-w-0 truncate font-medium hover:underline">
                    {p.title}
                  </Link>
                  <span className="flex shrink-0 items-center gap-3 text-sm text-muted-foreground">
                    <PostStatusBadge status={p.status} />
                    <RelativeTime date={p.updatedAt} />
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="sr-only">{Object.values(STATUS_LABELS).join(", ")}</p>
        </CardContent>
      </Card>
      {traffic && (
        <>
          <h2 className="text-sm font-medium text-muted-foreground">Readers, last {range.days} days (UTC)</h2>
          <Kpis totals={traffic.totals} previous={traffic.previous} periodLabel={`previous ${range.days} days`} />
          <RankedTable title="Your most read posts" rows={traffic.posts} first="Post" article />
        </>
      )}
    </>
  );
}
