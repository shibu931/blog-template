import { ScrollText } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { DataTable, type Column } from "@/components/shared/data-table/data-table";
import { DataTableToolbar } from "@/components/shared/data-table/data-table-toolbar";
import { DateRangePicker } from "@/components/shared/date-range-picker";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { RelativeTime } from "@/components/shared/relative-time";
import { Button } from "@/components/ui/button";
import { formatIsoDay, resolveDayRange } from "@/lib/date-range";
import { cursorParam, flattenSearchParams, hrefWith, lenient } from "@/lib/search-params";
import { listAuditActions, listAuditLogs, type AuditLogDTO } from "@/modules/audit";
import { getUserLabels } from "@/modules/users";
import { requireAdminPage } from "../_lib/guard";

export const metadata: Metadata = { title: "Audit log" };

const objectId = z.string().regex(/^[a-f0-9]{24}$/);
const paramsSchema = z.object({
  action: lenient(z.string().regex(/^[a-z0-9_.]{1,80}$/)),
  actor: lenient(objectId),
  targetType: lenient(z.string().regex(/^[a-z_]{1,40}$/)),
  targetId: lenient(
    z
      .string()
      .max(100)
      .regex(/^[A-Za-z0-9_.:-]+$/),
  ),
  after: cursorParam,
  before: cursorParam,
});

export default async function AuditLogPage({ searchParams }: PageProps<"/admin/audit-log">) {
  const { actor } = await requireAdminPage("audit.read");
  const params = flattenSearchParams(await searchParams);
  const query = paramsSchema.parse(params);
  const range = resolveDayRange(params, new Date());

  const [actions, page] = await Promise.all([
    listAuditActions(actor),
    listAuditLogs(actor, {
      action: query.action,
      actorUserId: query.actor,
      targetType: query.targetType,
      targetId: query.targetId,
      range,
      after: query.after,
      before: query.before,
    }),
  ]);
  const userIds = page.items.flatMap((e) => [e.actorUserId, e.targetType === "user" ? e.targetId : null]);
  const labels = await getUserLabels(
    actor,
    userIds.filter((id): id is string => !!id),
  );
  const userLabel = (id: string) => {
    const l = labels.get(id);
    return l ? `${l.name} (@${l.username})` : `Deleted user ${id.slice(-6)}`;
  };

  const columns: Column<AuditLogDTO>[] = [
    {
      key: "at",
      header: "When",
      cell: (e) => <RelativeTime date={e.at} className="whitespace-nowrap" />,
    },
    {
      key: "actor",
      header: "Who",
      cell: (e) =>
        e.actorUserId ? (
          <Link
            href={hrefWith("/admin/audit-log", params, { actor: e.actorUserId, after: undefined, before: undefined })}
            className="hover:underline"
          >
            {userLabel(e.actorUserId)}
          </Link>
        ) : (
          <span className="text-muted-foreground">System</span>
        ),
    },
    { key: "action", header: "Action", cell: (e) => <code className="text-xs">{e.action}</code> },
    {
      key: "target",
      header: "Target",
      hideBelow: "md",
      cell: (e) =>
        e.targetType === "user" && e.targetId ? (
          <Link href={`/admin/users/${e.targetId}`} className="hover:underline">
            {userLabel(e.targetId)}
          </Link>
        ) : (
          <span>
            {e.targetType}
            {e.targetId ? `: ${e.targetId}` : ""}
          </span>
        ),
    },
    {
      key: "details",
      header: "Details",
      hideBelow: "lg",
      cell: (e) =>
        e.changes || e.meta ? (
          <details className="max-w-md">
            <summary className="cursor-pointer text-xs text-muted-foreground">Show</summary>
            <pre className="mt-2 overflow-x-auto rounded bg-muted p-2 text-xs">
              {JSON.stringify({ changes: e.changes ?? undefined, meta: e.meta ?? undefined }, null, 2)}
            </pre>
          </details>
        ) : null,
    },
  ];

  const scoped = query.actor || query.targetId;

  return (
    <>
      <PageHeader
        title="Audit log"
        description="A permanent record of sign-ins, account changes and settings changes. Entries cannot be edited or deleted."
        actions={<DateRangePicker from={formatIsoDay(range.from)} to={formatIsoDay(range.to)} params={params} />}
      />
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <DataTableToolbar
          params={params}
          filters={[{ param: "action", label: "Actions", options: actions.map((a) => ({ value: a, label: a })) }]}
        />
        {scoped && (
          <Button variant="ghost" size="sm" asChild>
            <Link
              href={hrefWith("/admin/audit-log", params, {
                actor: undefined,
                targetType: undefined,
                targetId: undefined,
                after: undefined,
                before: undefined,
              })}
            >
              Clear {query.actor ? "person" : "target"} filter
            </Link>
          </Button>
        )}
      </div>
      <DataTable
        pathname="/admin/audit-log"
        params={params}
        caption="Audit log entries, newest first"
        columns={columns}
        rows={page.items}
        rowKey={(e) => e.id}
        nextCursor={page.nextCursor}
        prevCursor={page.prevCursor}
        empty={
          <EmptyState
            icon={ScrollText}
            title="No entries match"
            description="Try a wider date range or fewer filters."
            className="border-0"
          />
        }
      />
    </>
  );
}
