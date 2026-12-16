import { Users as UsersIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { RelativeTime } from "@/components/shared/relative-time";
import { DataTable, type Column } from "@/components/shared/data-table/data-table";
import { DataTableToolbar } from "@/components/shared/data-table/data-table-toolbar";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { formatDate } from "@/lib/format";
import { flattenSearchParams, lenient, searchQueryParam, tableParamsSchema } from "@/lib/search-params";
import { listUsers, USER_SORT_FIELDS, USER_STATUSES, type UserDTO } from "@/modules/users";
import { requireAdminPage } from "../_lib/guard";
import { roleOptions } from "./_lib";
import { StatusBadge } from "./user-badges";

export const metadata: Metadata = { title: "Users" };

const paramsSchema = tableParamsSchema({
  sortFields: USER_SORT_FIELDS,
  defaultSort: "createdAt",
  defaultDir: "desc",
}).extend({
  q: searchQueryParam,
  role: lenient(z.string().regex(/^[a-z_]{1,40}$/)),
  status: lenient(z.enum(USER_STATUSES)),
});

export default async function UsersPage({ searchParams }: PageProps<"/admin/users">) {
  const { actor } = await requireAdminPage("user.read");
  const params = flattenSearchParams(await searchParams);
  const query = paramsSchema.parse(params);

  const [roles, page] = await Promise.all([
    roleOptions(),
    listUsers(actor, {
      q: query.q || undefined,
      roleKey: query.role,
      status: query.status,
      sort: query.sort,
      dir: query.dir,
      after: query.after,
      before: query.before,
    }),
  ]);
  const roleName = new Map(roles.map((r) => [r.key, r.name]));
  const filtered = !!(query.q || query.role || query.status);

  const columns: Column<UserDTO>[] = [
    {
      key: "name",
      header: "User",
      sortKey: "name",
      cell: (u) => (
        <Link href={`/admin/users/${u.id}`} className="flex flex-col hover:underline">
          <span className="font-medium">{u.name}</span>
          <span className="text-xs text-muted-foreground">@{u.username}</span>
        </Link>
      ),
    },
    { key: "email", header: "Email", hideBelow: "md", cell: (u) => <span className="break-all">{u.email}</span> },
    {
      key: "role",
      header: "Role",
      cell: (u) => <Badge variant="secondary">{roleName.get(u.roleKey) ?? u.roleKey}</Badge>,
    },
    { key: "status", header: "Status", hideBelow: "sm", cell: (u) => <StatusBadge status={u.status} /> },
    { key: "createdAt", header: "Joined", sortKey: "createdAt", hideBelow: "lg", cell: (u) => formatDate(u.createdAt) },
    {
      key: "lastLoginAt",
      header: "Last sign-in",
      hideBelow: "lg",
      cell: (u) =>
        u.lastLoginAt ? <RelativeTime date={u.lastLoginAt} /> : <span className="text-muted-foreground">Never</span>,
    },
  ];

  return (
    <>
      <PageHeader title="Users" description="Everyone with an account. Open a user to change their role or access." />
      <DataTableToolbar
        params={params}
        searchParam="q"
        searchLabel="Search name, username or email"
        filters={[
          { param: "role", label: "Roles", options: roles.map((r) => ({ value: r.key, label: r.name })) },
          {
            param: "status",
            label: "Statuses",
            options: [
              { value: "active", label: "Active" },
              { value: "suspended", label: "Suspended" },
            ],
          },
        ]}
      />
      <DataTable
        pathname="/admin/users"
        params={params}
        caption="Users"
        columns={columns}
        rows={page.items}
        rowKey={(u) => u.id}
        sort={query.sort}
        dir={query.dir}
        nextCursor={page.nextCursor}
        prevCursor={page.prevCursor}
        empty={
          <EmptyState
            icon={UsersIcon}
            title={filtered ? "No users match these filters" : "No users yet"}
            className="border-0"
          />
        }
      />
    </>
  );
}
