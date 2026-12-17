import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/shared/page-header";
import { RelativeTime } from "@/components/shared/relative-time";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { listAuditLogs } from "@/modules/audit";
import { flattenTree, getCategoryTree } from "@/modules/categories";
import { defaultAttribution, getImport, getRawExtraction, suggestCategory } from "@/modules/importer";
import { CreateDraftDialog } from "@/modules/importer/components/create-draft-dialog";
import { RightsPanel } from "@/modules/importer/components/rights-panel";
import { ImportResult } from "@/modules/importer/components/import-result";
import { ImporterTabs } from "@/modules/importer/components/importer-tabs";
import { RetryButton } from "@/modules/importer/components/retry-button";
import { can } from "@/modules/rbac";
import { getDisplayNames } from "@/modules/users";
import { isAppError } from "@/server/errors";
import { requireAdminPage } from "../../_lib/guard";

export const metadata: Metadata = { title: "Import details" };

export default async function ImportDetailPage({ params }: PageProps<"/admin/importer/[id]">) {
  const { actor } = await requireAdminPage("importer.manage");
  const { id } = await params;
  let item;
  try {
    item = await getImport(actor, id);
  } catch (err) {
    if (isAppError(err) && err.code === "NOT_FOUND") notFound();
    throw err;
  }
  const canDraft = item.status === "extracted" && !item.postId && can(actor, "post.create");
  const [raw, audit, categories] = await Promise.all([
    getRawExtraction(actor, id),
    can(actor, "audit.read") ? listAuditLogs(actor, { targetType: "importRecord", targetId: id, limit: 50 }) : null,
    canDraft ? getCategoryTree().then(flattenTree) : [],
  ]);
  const meta = item.metadata;
  const sourceCategory = [meta?.category, meta?.subcategory].filter(Boolean).join(" › ") || null;
  const names = await getDisplayNames([
    item.importedBy,
    ...(item.rights.verifiedBy ? [item.rights.verifiedBy] : []),
    ...(audit?.items.flatMap((a) => (a.actorUserId ? [a.actorUserId] : [])) ?? []),
  ]);
  const paragraphs = raw?.text.split("\n\n") ?? [];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={item.metadata?.title ?? "Import details"}
        description={`Imported by ${names.get(item.importedBy) ?? "unknown"}.`}
        actions={
          <div className="flex flex-wrap gap-2">
            {item.postId && (
              <>
                <Button asChild size="sm" variant="outline">
                  <Link href={`/admin/importer/${item.id}/compare`}>Compare</Link>
                </Button>
                <Button asChild size="sm" variant="outline">
                  <Link href={`/admin/posts/${item.postId}/preview`}>Site preview</Link>
                </Button>
                <Button asChild size="sm" variant="outline">
                  <Link href={`/admin/posts/${item.postId}`}>Open draft</Link>
                </Button>
              </>
            )}
            <RetryButton id={item.id} hasDraft={!!item.postId} />
            {canDraft && (
              <CreateDraftDialog
                importId={item.id}
                categories={categories.map((c) => ({ id: c.id, label: c.breadcrumb.join(" › ") }))}
                defaults={{
                  title: meta?.title ?? "",
                  categoryId: suggestCategory(meta, categories)?.id ?? null,
                  sourceCategory,
                  tags: meta?.tags ?? [],
                  series: { title: meta?.seriesTitle ?? "", part: meta?.partNumber ?? null },
                  attribution: defaultAttribution(item),
                }}
              />
            )}
          </div>
        }
      />
      <ImporterTabs current="/admin/importer/history" />
      <ImportResult item={item} />
      <RightsPanel
        item={item}
        verifiedByName={item.rights.verifiedBy ? (names.get(item.rights.verifiedBy) ?? null) : null}
      />

      <Card>
        <CardHeader>
          <CardTitle as="h2">Extracted text</CardTitle>
          <CardDescription>
            Exactly as extracted from the source, before any editing. This copy is kept unchanged for comparison.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {paragraphs.length > 0 ? (
            <div
              className="max-h-[32rem] overflow-y-auto rounded-md border bg-muted/30 p-4"
              data-testid="raw-text"
              role="region"
              aria-label="Extracted text"
            >
              {paragraphs.map((p, i) => (
                <p key={i} className="mb-3 text-sm leading-relaxed whitespace-pre-line last:mb-0">
                  {p}
                </p>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">No text was extracted for this import.</p>
          )}
        </CardContent>
      </Card>

      {item.source && (
        <Card>
          <CardHeader>
            <CardTitle as="h2">Retrieval</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-1 text-sm">
            <p>
              Submitted: <span className="font-mono text-xs break-all">{item.submittedUrl}</span>
            </p>
            {item.finalUrl && (
              <p>
                Fetched: <span className="font-mono text-xs break-all">{item.finalUrl}</span>
                {item.httpStatus !== null && <> (HTTP {item.httpStatus})</>}
              </p>
            )}
            <p className="text-muted-foreground">
              Settings: {item.options.mode} mode
              {item.options.detectDuplicates ? ", duplicates checked" : ", duplicates not checked"}
              {item.options.integrityChecks ? ", integrity checked" : ", integrity not checked"}.
            </p>
          </CardContent>
        </Card>
      )}

      {audit && (
        <Card>
          <CardHeader>
            <CardTitle as="h2">Audit history</CardTitle>
          </CardHeader>
          <CardContent>
            {audit.items.length === 0 ? (
              <p className="text-sm text-muted-foreground">No entries.</p>
            ) : (
              <ul className="flex flex-col divide-y text-sm">
                {audit.items.map((a) => (
                  <li key={a.id} className="flex flex-wrap justify-between gap-2 py-2">
                    <span>
                      <span className="font-mono text-xs">{a.action}</span>
                      {typeof a.meta?.status === "string" && (
                        <span className="text-muted-foreground"> · {a.meta.status}</span>
                      )}
                      <span className="text-muted-foreground">
                        {" "}
                        · {a.actorUserId ? (names.get(a.actorUserId) ?? "unknown") : "system"}
                      </span>
                    </span>
                    <RelativeTime date={a.at} />
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
