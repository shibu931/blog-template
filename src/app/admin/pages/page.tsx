import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { RelativeTime } from "@/components/shared/relative-time";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { listPages } from "@/modules/pages";
import { PageStatusBadge, StarterPagesButton } from "@/modules/pages/components/page-panel";
import { requireAdminPage } from "../_lib/guard";

export const metadata: Metadata = { title: "Pages" };

export default async function PagesPage() {
  const { actor } = await requireAdminPage("page.manage");
  const pages = await listPages(actor);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Pages"
        description="Stand-alone pages such as About, Contact and Privacy, at addresses like /about."
        actions={
          <>
            <StarterPagesButton />
            <Button asChild>
              <Link href="/admin/pages/new">New page</Link>
            </Button>
          </>
        }
      />
      <Card>
        <CardContent className="pt-6">
          {pages.length === 0 ? (
            <EmptyState
              title="No pages yet"
              description="Create one, or start from About, Contact and Privacy drafts."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-xs text-muted-foreground">
                  <tr>
                    <th className="pr-4 pb-2 font-medium">Title</th>
                    <th className="pr-4 pb-2 font-medium">Address</th>
                    <th className="pr-4 pb-2 font-medium">Status</th>
                    <th className="pb-2 font-medium">Edited</th>
                  </tr>
                </thead>
                <tbody>
                  {pages.map((p) => (
                    <tr key={p.id} className="border-t">
                      <td className="py-2 pr-4">
                        <Link href={`/admin/pages/${p.id}`} className="font-medium hover:underline">
                          {p.title}
                        </Link>
                        {p.needsReview && (
                          <Badge variant="outline" className="ml-2">
                            Needs checking
                          </Badge>
                        )}
                      </td>
                      <td className="py-2 pr-4 text-muted-foreground">/{p.liveSlug ?? p.slug}</td>
                      <td className="py-2 pr-4">
                        <PageStatusBadge status={p.status} />
                      </td>
                      <td className="py-2 text-muted-foreground">
                        <RelativeTime date={p.updatedAt} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
