import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { flattenSearchParams, hrefWith, lenient } from "@/lib/search-params";
import { listRedirects } from "@/modules/redirects";
import { RedirectForm, RedirectRow } from "@/modules/redirects/components/redirect-manager";
import { requireAdminPage } from "../_lib/guard";

export const metadata: Metadata = { title: "Redirects" };

const paramsSchema = z.object({ page: lenient(z.coerce.number().int().min(1).max(10_000)) });

export default async function RedirectsPage({ searchParams }: PageProps<"/admin/redirects">) {
  const { actor } = await requireAdminPage("redirect.manage");
  const params = paramsSchema.parse(flattenSearchParams(await searchParams));
  const page = params.page ?? 1;
  const list = await listRedirects(actor, { page });
  const pages = Math.max(1, Math.ceil(list.total / list.pageSize));
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Redirects"
        description="Send old addresses to new ones. Changing a published article's address adds one automatically."
      />
      <Card>
        <CardHeader>
          <CardTitle as="h2">Add a redirect</CardTitle>
          <CardDescription>
            Loops and chains are refused or collapsed. Existing pages always win over a redirect from the same address.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <RedirectForm />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle as="h2">All redirects ({list.total})</CardTitle>
        </CardHeader>
        <CardContent>
          {list.items.length === 0 ? (
            <EmptyState
              title="No redirects yet"
              description="Redirects you add, and ones created by address changes, appear here."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-xs text-muted-foreground">
                  <tr>
                    <th className="pr-4 pb-2 font-medium">From</th>
                    <th className="pr-4 pb-2 font-medium">To</th>
                    <th className="pr-4 pb-2 font-medium">Type</th>
                    <th className="pr-4 pb-2 font-medium">Hits</th>
                    <th className="pb-2" />
                  </tr>
                </thead>
                <tbody>
                  {list.items.map((item) => (
                    <RedirectRow key={item.id} item={item} />
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {pages > 1 && (
            <div className="mt-4 flex items-center gap-2 text-sm">
              {page > 1 && (
                <Button asChild variant="outline" size="sm">
                  <Link href={hrefWith("/admin/redirects", {}, { page: String(page - 1) })}>Previous</Link>
                </Button>
              )}
              <span className="text-muted-foreground">
                Page {page} of {pages}
              </span>
              {page < pages && (
                <Button asChild variant="outline" size="sm">
                  <Link href={hrefWith("/admin/redirects", {}, { page: String(page + 1) })}>Next</Link>
                </Button>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
