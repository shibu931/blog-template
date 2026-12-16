import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { hrefWith, PAGE_KEYS, type ParamValues } from "@/lib/search-params";
import { cn } from "@/lib/utils";
import { DataTablePagination } from "./data-table-pagination";

export interface Column<T> {
  key: string;
  header: string;
  cell: (row: T) => ReactNode;
  /** Sort key sent in `?sort=`; omit for unsortable columns. */
  sortKey?: string;
  className?: string;
  /** Hide below this breakpoint to keep narrow screens readable. */
  hideBelow?: "sm" | "md" | "lg";
}

const HIDE = { sm: "hidden sm:table-cell", md: "hidden md:table-cell", lg: "hidden lg:table-cell" } as const;

/**
 * Server-rendered table driven by URL state (sort, filters, cursor). Sorting and paging
 * are plain links, so they work before hydration and are shareable/bookmarkable.
 */
export function DataTable<T>({
  pathname,
  params,
  columns,
  rows,
  rowKey,
  sort,
  dir,
  nextCursor,
  prevCursor,
  empty,
  caption,
}: {
  pathname: string;
  params: ParamValues;
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  sort?: string;
  dir?: "asc" | "desc";
  nextCursor: string | null;
  prevCursor: string | null;
  empty: ReactNode;
  /** Accessible table name. */
  caption: string;
}) {
  return (
    <div className="flex flex-col gap-3">
      <div className="overflow-x-auto rounded-lg border">
        <Table>
          <caption className="sr-only">{caption}</caption>
          <TableHeader>
            <TableRow>
              {columns.map((col) => (
                <TableHead
                  key={col.key}
                  className={cn(col.className, col.hideBelow && HIDE[col.hideBelow])}
                  aria-sort={
                    col.sortKey && sort === col.sortKey ? (dir === "asc" ? "ascending" : "descending") : undefined
                  }
                >
                  {col.sortKey ? (
                    <SortLink pathname={pathname} params={params} column={col} sort={sort} dir={dir} />
                  ) : (
                    col.header
                  )}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={columns.length} className="p-4">
                  {empty}
                </TableCell>
              </TableRow>
            ) : (
              rows.map((row) => (
                <TableRow key={rowKey(row)}>
                  {columns.map((col) => (
                    <TableCell key={col.key} className={cn(col.className, col.hideBelow && HIDE[col.hideBelow])}>
                      {col.cell(row)}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
      <DataTablePagination pathname={pathname} params={params} nextCursor={nextCursor} prevCursor={prevCursor} />
    </div>
  );
}

function SortLink<T>({
  pathname,
  params,
  column,
  sort,
  dir,
}: {
  pathname: string;
  params: ParamValues;
  column: Column<T>;
  sort?: string;
  dir?: "asc" | "desc";
}) {
  const active = sort === column.sortKey;
  const nextDir = active && dir === "desc" ? "asc" : "desc";
  const Icon = !active ? ArrowUpDown : dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <Link
      href={hrefWith(pathname, params, { ...PAGE_KEYS, sort: column.sortKey, dir: nextDir })}
      className="-mx-2 inline-flex items-center gap-1 rounded px-2 py-1 hover:bg-muted"
      aria-label={`Sort by ${column.header}, ${nextDir === "asc" ? "ascending" : "descending"}`}
    >
      {column.header}
      <Icon aria-hidden className={cn("size-3.5", !active && "text-muted-foreground")} />
    </Link>
  );
}
