import { UserPen } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { DataTable, type Column } from "@/components/shared/data-table/data-table";
import { DataTableToolbar } from "@/components/shared/data-table/data-table-toolbar";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { formatDate, formatNumber } from "@/lib/format";
import { flattenSearchParams, lenient, searchQueryParam, tableParamsSchema } from "@/lib/search-params";
import { AUTHOR_SORT_FIELDS, listAuthorsForAdmin, type AuthorProfileDTO } from "@/modules/authors";
import { requireAdminPage } from "../_lib/guard";

export const metadata: Metadata = { title: "Authors" };

const paramsSchema = tableParamsSchema({
  sortFields: AUTHOR_SORT_FIELDS,
  defaultSort: "joinedAt",
  defaultDir: "desc",
}).extend({
  q: searchQueryParam,
  verified: lenient(z.enum(["yes", "no"])),
});

export default async function AuthorsPage({ searchParams }: PageProps<"/admin/authors">) {
  const { actor } = await requireAdminPage("author.manage");
  const params = flattenSearchParams(await searchParams);
  const query = paramsSchema.parse(params);
  const page = await listAuthorsForAdmin(actor, {
    q: query.q || undefined,
    verified: query.verified ? query.verified === "yes" : undefined,
    sort: query.sort,
    dir: query.dir,
    after: query.after,
    before: query.before,
  });
  const filtered = !!(query.q || query.verified);

  const columns: Column<AuthorProfileDTO>[] = [
    {
      key: "name",
      header: "Author",
      sortKey: "displayName",
      cell: (a) => (
        <Link href={`/admin/authors/${a.id}`} className="flex flex-col hover:underline">
          <span className="font-medium">{a.displayName}</span>
          <span className="text-xs text-muted-foreground">{a.slug}</span>
        </Link>
      ),
    },
    {
      key: "verified",
      header: "Verified",
      cell: (a) => (a.verified ? <Badge>Verified</Badge> : <Badge variant="outline">No</Badge>),
    },
    {
      key: "followers",
      header: "Followers",
      sortKey: "followerCount",
      hideBelow: "sm",
      cell: (a) => formatNumber(a.followerCount),
    },
    { key: "joined", header: "Joined", sortKey: "joinedAt", hideBelow: "md", cell: (a) => formatDate(a.joinedAt) },
  ];

  return (
    <>
      <PageHeader title="Authors" description="Public author profiles. Open one to edit it or verify the author." />
      <DataTableToolbar
        params={params}
        searchParam="q"
        searchLabel="Search name or profile name"
        filters={[
          {
            param: "verified",
            label: "Verification",
            options: [
              { value: "yes", label: "Verified" },
              { value: "no", label: "Not verified" },
            ],
          },
        ]}
      />
      <DataTable
        pathname="/admin/authors"
        params={params}
        caption="Authors"
        columns={columns}
        rows={page.items}
        rowKey={(a) => a.id}
        sort={query.sort}
        dir={query.dir}
        nextCursor={page.nextCursor}
        prevCursor={page.prevCursor}
        empty={
          <EmptyState
            icon={UserPen}
            title={filtered ? "No authors match these filters" : "No authors yet"}
            description={filtered ? undefined : "A profile is created when someone writes their first post."}
            className="border-0"
          />
        }
      />
    </>
  );
}
