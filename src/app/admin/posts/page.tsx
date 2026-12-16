import { FileText, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { DataTable, type Column } from "@/components/shared/data-table/data-table";
import { DataTableToolbar } from "@/components/shared/data-table/data-table-toolbar";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { RelativeTime } from "@/components/shared/relative-time";
import { Button } from "@/components/ui/button";
import { formatNumber } from "@/lib/format";
import { flattenSearchParams, hrefWith, lenient, searchQueryParam, tableParamsSchema } from "@/lib/search-params";
import { cn } from "@/lib/utils";
import {
  countPostsByStatus,
  listAuthorFilterOptions,
  listPostsForAdmin,
  POST_SORT_FIELDS,
  POST_STATUSES,
  readsAllPosts,
  STATUS_LABELS,
  type PostListItemDTO,
  type PostStatus,
} from "@/modules/posts";
import { PostStatusBadge } from "@/modules/posts/components/status-badge";
import { can } from "@/modules/rbac";
import { requireAdminPage } from "../_lib/guard";
import { categoryOptions } from "./_lib";

export const metadata: Metadata = { title: "Posts" };

const objectId = z.string().regex(/^[a-f0-9]{24}$/);
const paramsSchema = tableParamsSchema({
  sortFields: POST_SORT_FIELDS,
  defaultSort: "updatedAt",
  defaultDir: "desc",
}).extend({
  q: searchQueryParam,
  status: lenient(z.enum(POST_STATUSES)),
  view: lenient(z.enum(["mine", "trash"])),
  category: lenient(objectId),
  author: lenient(objectId),
});

/** Tabs, in workflow order. */
const TABS: (PostStatus | "all")[] = [
  "all",
  "draft",
  "pending_review",
  "rejected",
  "approved",
  "scheduled",
  "published",
  "archived",
  "flagged",
];

export default async function PostsPage({ searchParams }: PageProps<"/admin/posts">) {
  const { actor } = await requireAdminPage();
  const seesAll = readsAllPosts(actor);
  if (!seesAll && !can(actor, "post.read.own")) notFound();
  const params = flattenSearchParams(await searchParams);
  const query = paramsSchema.parse(params);
  const trash = query.view === "trash" && can(actor, "post.delete.any");
  const mine = query.view === "mine";

  const [page, counts, categories, authors] = await Promise.all([
    listPostsForAdmin(actor, {
      q: query.q || undefined,
      status: trash ? undefined : query.status,
      categoryId: query.category,
      authorId: query.author,
      trash,
      mine,
      sort: query.sort,
      dir: query.dir,
      after: query.after,
      before: query.before,
    }),
    countPostsByStatus(actor, { mine }),
    categoryOptions(),
    listAuthorFilterOptions(actor),
  ]);
  const filtered = !!(query.q || query.status || query.category || query.author);

  const columns: Column<PostListItemDTO>[] = [
    {
      key: "title",
      header: "Title",
      sortKey: "title",
      cell: (p) => (
        <div className="flex min-w-0 flex-col">
          <Link href={`/admin/posts/${p.id}`} className="font-medium hover:underline">
            {p.title}
          </Link>
          <span className="truncate text-xs text-muted-foreground">
            {p.category ?? "Uncategorized"}
            {p.tagCount > 0 ? ` · ${p.tagCount} ${p.tagCount === 1 ? "tag" : "tags"}` : ""}
          </span>
        </div>
      ),
    },
    ...(seesAll
      ? [{ key: "author", header: "Author", hideBelow: "md" as const, cell: (p: PostListItemDTO) => p.author }]
      : []),
    {
      key: "status",
      header: "Status",
      cell: (p) => (
        <div className="flex flex-col items-start gap-1">
          <PostStatusBadge status={p.status} />
          {p.publicPath && (
            <Link href={p.publicPath} className="text-xs text-muted-foreground hover:underline">
              Live
            </Link>
          )}
        </div>
      ),
    },
    {
      key: "words",
      header: "Words",
      hideBelow: "lg",
      className: "text-right tabular-nums",
      cell: (p) => formatNumber(p.wordCount),
    },
    {
      key: "updatedAt",
      header: trash ? "Deleted" : "Updated",
      sortKey: "updatedAt",
      hideBelow: "sm",
      cell: (p) => <RelativeTime date={trash && p.deletedAt ? p.deletedAt : p.updatedAt} />,
    },
  ];

  const tabHref = (changes: Record<string, string | undefined>) =>
    hrefWith("/admin/posts", params, { ...changes, after: undefined, before: undefined });
  const activeTab = trash ? "trash" : (query.status ?? "all");

  return (
    <>
      <PageHeader
        title="Posts"
        description={seesAll ? "Every post on the site." : "Your posts."}
        actions={
          can(actor, "post.create") ? (
            <Button asChild>
              <Link href="/admin/posts/new">
                <Plus aria-hidden />
                New post
              </Link>
            </Button>
          ) : null
        }
      />
      <nav aria-label="Post status" className="-mb-1 overflow-x-auto">
        <ul className="flex gap-1 border-b">
          {TABS.map((tab) => {
            const count = tab === "all" ? counts.all : counts[tab];
            if (tab !== "all" && count === 0 && activeTab !== tab) return null;
            const active = activeTab === tab;
            return (
              <li key={tab}>
                <Link
                  href={tabHref({ status: tab === "all" ? undefined : tab, view: mine ? "mine" : undefined })}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm whitespace-nowrap",
                    active
                      ? "border-primary font-medium"
                      : "border-transparent text-muted-foreground hover:text-foreground",
                  )}
                >
                  {tab === "all" ? "All" : STATUS_LABELS[tab]}
                  <span className="text-xs text-muted-foreground tabular-nums">{formatNumber(count)}</span>
                </Link>
              </li>
            );
          })}
          {can(actor, "post.delete.any") && (
            <li className="ml-auto">
              <Link
                href={tabHref({ view: trash ? undefined : "trash", status: undefined })}
                aria-current={trash ? "page" : undefined}
                className={cn(
                  "inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm whitespace-nowrap",
                  trash
                    ? "border-primary font-medium"
                    : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                Trash
                <span className="text-xs text-muted-foreground tabular-nums">{formatNumber(counts.trash)}</span>
              </Link>
            </li>
          )}
        </ul>
      </nav>
      <DataTableToolbar
        params={params}
        searchParam="q"
        searchLabel="Search titles"
        filters={[
          ...(seesAll && !trash
            ? [
                {
                  param: "view",
                  label: "Everyone's posts",
                  options: [{ value: "mine", label: "Only mine" }],
                },
              ]
            : []),
          {
            param: "category",
            label: "All categories",
            options: categories.map((c) => ({ value: c.id, label: c.label })),
          },
          ...(authors.length > 0 && !mine
            ? [
                {
                  param: "author",
                  label: "All authors",
                  options: authors.map((a) => ({ value: a.id, label: a.displayName })),
                },
              ]
            : []),
        ]}
      />
      <DataTable
        pathname="/admin/posts"
        params={params}
        caption="Posts"
        columns={columns}
        rows={page.items}
        rowKey={(p) => p.id}
        sort={query.sort}
        dir={query.dir}
        nextCursor={page.nextCursor}
        prevCursor={page.prevCursor}
        empty={
          <EmptyState
            icon={FileText}
            title={trash ? "The trash is empty" : filtered ? "No posts match these filters" : "No posts yet"}
            description={!filtered && !trash && can(actor, "post.create") ? "Start with a new draft." : undefined}
            className="border-0"
          />
        }
      />
    </>
  );
}
