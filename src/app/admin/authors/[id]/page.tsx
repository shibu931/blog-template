import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDate, formatNumber } from "@/lib/format";
import { getAuthorForAdmin } from "@/modules/authors";
import { AuthorProfileForm } from "@/modules/authors/components/author-profile-form";
import { VerifyAuthorButton } from "@/modules/authors/components/verify-author-button";
import { getAuthorPostStats, STATUS_LABELS } from "@/modules/posts";
import { can } from "@/modules/rbac";
import { isAppError } from "@/server/errors";
import { requireAdminPage } from "../../_lib/guard";

export const metadata: Metadata = { title: "Author" };

export default async function AuthorDetailPage({ params }: PageProps<"/admin/authors/[id]">) {
  const { actor } = await requireAdminPage("author.manage");
  const { id } = await params;
  const author = await getAuthorForAdmin(actor, id).catch((err) => {
    if (isAppError(err) && err.code === "NOT_FOUND") notFound();
    throw err;
  });
  const stats = await getAuthorPostStats(actor, id).catch(() => null);

  return (
    <>
      <PageHeader
        title={author.displayName}
        description={
          <>
            <Link href="/admin/authors" className="underline underline-offset-4">
              Authors
            </Link>{" "}
            · joined {formatDate(author.joinedAt)} · {formatNumber(author.followerCount)} followers
          </>
        }
        actions={
          can(actor, "author.verify") ? <VerifyAuthorButton id={author.id} verified={author.verified} /> : undefined
        }
      />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <AuthorProfileForm profile={author} adminFor={author.id} />
        <aside className="flex flex-col gap-6" aria-label="Author summary">
          <Card>
            <CardHeader>
              <CardTitle as="h2">Status</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-2 text-sm">
              <p>{author.verified ? <Badge>Verified</Badge> : <Badge variant="outline">Not verified</Badge>}</p>
              {stats ? (
                <>
                  <p>
                    {formatNumber(stats.total)} posts · {formatNumber(stats.words)} words
                  </p>
                  <ul className="text-muted-foreground">
                    {Object.entries(stats.byStatus)
                      .filter(([, n]) => n > 0)
                      .map(([status, n]) => (
                        <li key={status}>
                          {STATUS_LABELS[status as keyof typeof STATUS_LABELS]}: {n}
                        </li>
                      ))}
                  </ul>
                </>
              ) : (
                <p className="text-muted-foreground">Post figures aren&apos;t available to your role.</p>
              )}
            </CardContent>
          </Card>
        </aside>
      </div>
    </>
  );
}
