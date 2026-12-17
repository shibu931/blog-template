import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { RelativeTime } from "@/components/shared/relative-time";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { flattenSearchParams, hrefWith, lenient } from "@/lib/search-params";
import { IMPORT_STATUSES, listImports, METHOD_LABELS, RIGHTS_LABELS, STATUS_LABELS } from "@/modules/importer";
import { StatusBadge } from "@/modules/importer/components/import-result";
import { ImporterTabs } from "@/modules/importer/components/importer-tabs";
import { RetryButton } from "@/modules/importer/components/retry-button";
import { getDisplayNames } from "@/modules/users";
import { requireAdminPage } from "../../_lib/guard";

export const metadata: Metadata = { title: "Import history" };

const paramsSchema = z.object({
  status: lenient(z.enum(IMPORT_STATUSES)),
  page: lenient(z.coerce.number().int().min(1).max(10_000)),
});

export default async function ImportHistoryPage({ searchParams }: PageProps<"/admin/importer/history">) {
  const { actor } = await requireAdminPage("importer.manage");
  const params = paramsSchema.parse(flattenSearchParams(await searchParams));
  const page = params.page ?? 1;
  const list = await listImports(actor, { status: params.status, page });
  const people = await getDisplayNames(list.items.map((i) => i.importedBy));
  const pages = Math.max(1, Math.ceil(list.total / list.pageSize));
  const current = { status: params.status };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Story Importer"
        description="Every import attempt, newest first. Only Super Admins can see this."
      />
      <ImporterTabs current="/admin/importer/history" />
      <nav aria-label="Filter by status" className="flex flex-wrap gap-3 text-sm">
        <Link
          className={!params.status ? "font-medium underline" : "text-muted-foreground"}
          href="/admin/importer/history"
        >
          All
        </Link>
        {IMPORT_STATUSES.map((s) => (
          <Link
            key={s}
            className={params.status === s ? "font-medium underline" : "text-muted-foreground"}
            href={hrefWith("/admin/importer/history", {}, { status: s })}
          >
            {STATUS_LABELS[s]}
          </Link>
        ))}
      </nav>
      {list.items.length === 0 ? (
        <EmptyState title="No imports yet" description="Imports you run appear here with their status and source." />
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <Table data-testid="import-history">
            <TableHeader>
              <TableRow>
                <TableHead>Story / address</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Method</TableHead>
                <TableHead className="text-right">Words</TableHead>
                <TableHead>Duplicates</TableHead>
                <TableHead>Rights</TableHead>
                <TableHead>Imported</TableHead>
                <TableHead>
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.items.map((item) => (
                <TableRow key={item.id} data-testid="import-row">
                  <TableCell className="max-w-xs">
                    <Link href={`/admin/importer/${item.id}`} className="font-medium hover:underline">
                      {item.metadata?.title ?? "Untitled"}
                    </Link>
                    <p className="truncate font-mono text-xs text-muted-foreground" title={item.submittedUrl}>
                      {item.source?.originalHost ?? item.submittedUrl}
                    </p>
                    {item.error && <p className="text-xs text-destructive">{item.error}</p>}
                  </TableCell>
                  <TableCell>
                    <StatusBadge status={item.status} />
                  </TableCell>
                  <TableCell className="text-sm">{item.method ? METHOD_LABELS[item.method] : "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {item.stats.words ? item.stats.words.toLocaleString("en-US") : "—"}
                  </TableCell>
                  <TableCell className="text-sm">
                    {item.duplicates.length ? `${item.duplicates.length} possible` : "None found"}
                  </TableCell>
                  <TableCell className="text-sm">{RIGHTS_LABELS[item.rights.status]}</TableCell>
                  <TableCell className="text-sm">
                    <RelativeTime date={item.createdAt} />
                    <span className="block text-xs text-muted-foreground">
                      {people.get(item.importedBy) ?? "Unknown"}
                    </span>
                  </TableCell>
                  <TableCell className="text-right whitespace-nowrap">
                    {item.postId && (
                      <Button asChild size="sm" variant="ghost">
                        <Link href={`/admin/posts/${item.postId}`}>Open draft</Link>
                      </Button>
                    )}
                    {(item.status === "failed" || item.status === "needs_choice") && (
                      <RetryButton id={item.id} hasDraft={!!item.postId} />
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {pages > 1 && (
        <div className="flex items-center gap-2 text-sm">
          {page > 1 && (
            <Button asChild variant="outline" size="sm">
              <Link href={hrefWith("/admin/importer/history", current, { page: String(page - 1) })}>Previous</Link>
            </Button>
          )}
          <span className="text-muted-foreground">
            Page {page} of {pages}
          </span>
          {page < pages && (
            <Button asChild variant="outline" size="sm">
              <Link href={hrefWith("/admin/importer/history", current, { page: String(page + 1) })}>Next</Link>
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
