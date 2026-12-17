import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { RelativeTime } from "@/components/shared/relative-time";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getHealthReport, listBrokenLinks } from "@/modules/seo";
import { LinkCheckButton } from "@/modules/seo/components/link-check-button";
import { SeoSettingsForm } from "@/modules/seo/components/seo-settings-form";
import { getSettings } from "@/modules/settings";
import { requireAdminPage } from "../_lib/guard";

export const metadata: Metadata = { title: "SEO" };

const SEVERITY = { error: "destructive", warning: "secondary", info: "outline" } as const;

export default async function SeoPage() {
  const { actor } = await requireAdminPage("seo.manage");
  const [report, broken, settings] = await Promise.all([
    getHealthReport(actor),
    listBrokenLinks(actor),
    getSettings("seo"),
  ]);
  const worst = report.rows.filter((r) => r.issues.length > 0).slice(0, 25);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="SEO"
        description="How findable your published articles are, and what to fix first."
        actions={<LinkCheckButton />}
      />
      <div className="grid gap-4 sm:grid-cols-4" data-testid="seo-summary">
        <Stat label="Articles checked" value={String(report.total)} />
        <Stat label="Average score" value={`${report.averageScore}/100`} />
        <Stat label="Errors" value={String(report.counts.error)} />
        <Stat label="Warnings" value={String(report.counts.warning)} />
      </div>
      <Card>
        <CardHeader>
          <CardTitle as="h2">Articles to improve</CardTitle>
          <CardDescription>Lowest scores first. Fix errors before warnings.</CardDescription>
        </CardHeader>
        <CardContent>
          {worst.length === 0 ? (
            <EmptyState
              title={report.total === 0 ? "Nothing published yet" : "No issues found"}
              description={
                report.total === 0
                  ? "Published articles are checked here."
                  : "Every published article passes the checks."
              }
            />
          ) : (
            <ul className="flex flex-col divide-y">
              {worst.map((row) => (
                <li key={row.id} className="flex flex-col gap-2 py-3" data-testid="seo-row">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <Link href={`/admin/posts/${row.id}`} className="font-medium hover:underline">
                      {row.title}
                    </Link>
                    <span className="text-sm text-muted-foreground tabular-nums">{row.score}/100</span>
                  </div>
                  <ul className="flex flex-col gap-1 text-sm">
                    {row.issues.map((i) => (
                      <li key={i.code} className="flex items-start gap-2">
                        <Badge variant={SEVERITY[i.severity]}>{i.severity}</Badge>
                        <span>{i.message}</span>
                      </li>
                    ))}
                  </ul>
                  {row.suggestions.length > 0 && (
                    <p className="text-sm text-muted-foreground">
                      Could link to:{" "}
                      {row.suggestions.map((s, i) => (
                        <span key={s.id}>
                          {i > 0 && ", "}
                          <Link href={s.path} className="underline">
                            {s.title}
                          </Link>
                        </span>
                      ))}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle as="h2">Broken links</CardTitle>
          <CardDescription>
            {report.lastLinkCheck ? (
              <>
                Last checked <RelativeTime date={report.lastLinkCheck} />. External sites that block automated checks
                are not counted as broken.
              </>
            ) : (
              "Not checked yet. The check runs daily in the background, or use “Check links now”."
            )}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {broken.length === 0 ? (
            <p className="text-sm text-muted-foreground">No broken links found.</p>
          ) : (
            <ul className="flex flex-col divide-y text-sm" data-testid="broken-links">
              {broken.map((b) => (
                <li key={b.url} className="py-2">
                  <p className="font-mono text-xs break-all">{b.url}</p>
                  <p className="text-muted-foreground">
                    {b.detail || (b.status ? `HTTP ${b.status}` : "Broken")} · in{" "}
                    {b.posts.map((p, i) => (
                      <span key={p.id}>
                        {i > 0 && ", "}
                        <Link href={`/admin/posts/${p.id}`} className="underline">
                          {p.title}
                        </Link>
                      </span>
                    ))}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle as="h2">Search engines</CardTitle>
          <CardDescription>
            Sitemap: <code>/sitemap.xml</code> · robots: <code>/robots.txt</code>
          </CardDescription>
        </CardHeader>
        <CardContent>
          <SeoSettingsForm initial={settings} />
        </CardContent>
      </Card>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <Card>
      <CardContent className="pt-6">
        <p className="text-sm text-muted-foreground">{label}</p>
        <p className="text-2xl font-semibold tabular-nums">{value}</p>
      </CardContent>
    </Card>
  );
}
