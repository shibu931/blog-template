import { Bell } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { DataTablePagination } from "@/components/shared/data-table/data-table-pagination";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { RelativeTime } from "@/components/shared/relative-time";
import { Button } from "@/components/ui/button";
import { cursorParam, flattenSearchParams, hrefWith, lenient } from "@/lib/search-params";
import { cn } from "@/lib/utils";
import { countUnreadNotifications, listNotifications } from "@/modules/notifications";
import { requireAdminPage } from "../_lib/guard";
import { MarkAllReadButton } from "./mark-read-button";

export const metadata: Metadata = { title: "Notifications" };

const paramsSchema = z.object({ filter: lenient(z.enum(["unread"])), after: cursorParam, before: cursorParam });

export default async function NotificationsPage({ searchParams }: PageProps<"/admin/notifications">) {
  const { actor } = await requireAdminPage();
  const params = flattenSearchParams(await searchParams);
  const query = paramsSchema.parse(params);
  const unreadOnly = query.filter === "unread";
  const [page, unread] = await Promise.all([
    listNotifications(actor, { unreadOnly, after: query.after, before: query.before }),
    countUnreadNotifications(actor),
  ]);
  const tab = (value: "unread" | undefined, label: string) => (
    <Button variant={query.filter === value ? "secondary" : "ghost"} size="sm" asChild>
      <Link
        href={hrefWith("/admin/notifications", {}, { filter: value })}
        aria-current={query.filter === value ? "page" : undefined}
      >
        {label}
      </Link>
    </Button>
  );

  return (
    <>
      <PageHeader
        title="Notifications"
        description="Updates about your account."
        actions={unread > 0 && <MarkAllReadButton />}
      />
      <nav aria-label="Filter notifications" className="flex gap-1">
        {tab(undefined, "All")}
        {tab("unread", unread > 0 ? `Unread (${unread > 99 ? "99+" : unread})` : "Unread")}
      </nav>
      {page.items.length === 0 ? (
        <EmptyState icon={Bell} title={unreadOnly ? "No unread notifications" : "No notifications yet"} />
      ) : (
        <ul className="divide-y rounded-lg border">
          {page.items.map((n) => (
            <li key={n.id} className={cn("flex gap-3 px-4 py-3 text-sm", !n.read && "bg-muted/50")}>
              <span
                aria-label={n.read ? undefined : "Unread"}
                className={cn("mt-1.5 size-2 shrink-0 rounded-full", n.read ? "bg-transparent" : "bg-primary")}
              />
              <div className="min-w-0 flex-1">
                {n.link ? (
                  <Link href={n.link} className="font-medium hover:underline">
                    {n.title}
                  </Link>
                ) : (
                  <p className="font-medium">{n.title}</p>
                )}
                {n.body && <p className="text-muted-foreground">{n.body}</p>}
              </div>
              <RelativeTime date={n.createdAt} className="shrink-0 text-xs text-muted-foreground" />
            </li>
          ))}
        </ul>
      )}
      <DataTablePagination
        pathname="/admin/notifications"
        params={params}
        nextCursor={page.nextCursor}
        prevCursor={page.prevCursor}
      />
    </>
  );
}
