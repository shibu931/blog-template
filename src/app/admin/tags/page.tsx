import { Tags as TagsIcon } from "lucide-react";
import type { Metadata } from "next";
import { DataTable, type Column } from "@/components/shared/data-table/data-table";
import { DataTableToolbar } from "@/components/shared/data-table/data-table-toolbar";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { formatDate, formatNumber } from "@/lib/format";
import { flattenSearchParams, searchQueryParam, tableParamsSchema } from "@/lib/search-params";
import { listTags, TAG_SORT_FIELDS, type TagDTO } from "@/modules/tags";
import { NewTagButton, TagRowActions } from "@/modules/tags/components/tag-dialogs";
import { requireAdminPage } from "../_lib/guard";

export const metadata: Metadata = { title: "Tags" };

const paramsSchema = tableParamsSchema({
  sortFields: TAG_SORT_FIELDS,
  defaultSort: "postCount",
  defaultDir: "desc",
}).extend({
  q: searchQueryParam,
});

export default async function TagsPage({ searchParams }: PageProps<"/admin/tags">) {
  const { actor } = await requireAdminPage("tag.manage");
  const params = flattenSearchParams(await searchParams);
  const query = paramsSchema.parse(params);
  const page = await listTags(actor, {
    q: query.q || undefined,
    sort: query.sort,
    dir: query.dir,
    after: query.after,
    before: query.before,
  });

  const columns: Column<TagDTO>[] = [
    {
      key: "name",
      header: "Tag",
      cell: (t) => (
        <div className="flex flex-col">
          <span className="font-medium">{t.name}</span>
          <span className="text-xs text-muted-foreground">{t.slug}</span>
        </div>
      ),
    },
    {
      key: "postCount",
      header: "Posts",
      sortKey: "postCount",
      className: "text-right tabular-nums",
      cell: (t) => formatNumber(t.postCount),
    },
    {
      key: "createdAt",
      header: "Created",
      sortKey: "createdAt",
      hideBelow: "md",
      cell: (t) => formatDate(t.createdAt),
    },
    { key: "actions", header: "Actions", className: "w-12 text-right", cell: (t) => <TagRowActions tag={t} /> },
  ];

  return (
    <>
      <PageHeader title="Tags" description="Authors pick from these tags when writing." actions={<NewTagButton />} />
      <DataTableToolbar params={params} searchParam="q" searchLabel="Search tags" />
      <DataTable
        pathname="/admin/tags"
        params={params}
        caption="Tags"
        columns={columns}
        rows={page.items}
        rowKey={(t) => t.id}
        sort={query.sort}
        dir={query.dir}
        nextCursor={page.nextCursor}
        prevCursor={page.prevCursor}
        empty={<EmptyState icon={TagsIcon} title={query.q ? "No tags match" : "No tags yet"} className="border-0" />}
      />
    </>
  );
}
