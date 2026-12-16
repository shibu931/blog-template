import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { hrefWith, PAGE_KEYS, type ParamValues } from "@/lib/search-params";

/** Previous/next links for cursor pagination (no page numbers: keyset paging has none). */
export function DataTablePagination({
  pathname,
  params,
  nextCursor,
  prevCursor,
}: {
  pathname: string;
  params: ParamValues;
  nextCursor: string | null;
  prevCursor: string | null;
}) {
  if (!nextCursor && !prevCursor) return null;
  return (
    <nav aria-label="Pagination" className="flex items-center justify-end gap-2">
      {prevCursor ? (
        <Button variant="outline" size="sm" asChild>
          <Link href={hrefWith(pathname, params, { ...PAGE_KEYS, before: prevCursor })} rel="prev">
            <ChevronLeft aria-hidden />
            Previous
          </Link>
        </Button>
      ) : (
        <Button variant="outline" size="sm" disabled>
          <ChevronLeft aria-hidden />
          Previous
        </Button>
      )}
      {nextCursor ? (
        <Button variant="outline" size="sm" asChild>
          <Link href={hrefWith(pathname, params, { ...PAGE_KEYS, after: nextCursor })} rel="next">
            Next
            <ChevronRight aria-hidden />
          </Link>
        </Button>
      ) : (
        <Button variant="outline" size="sm" disabled>
          Next
          <ChevronRight aria-hidden />
        </Button>
      )}
    </nav>
  );
}
