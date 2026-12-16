import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateTime, formatNumber } from "@/lib/format";
import { flattenSearchParams, lenient } from "@/lib/search-params";
import { compareRevisions, getPostForEditor, listRevisions, type RevisionComparisonDTO } from "@/modules/posts";
import { RestoreRevisionButton } from "@/modules/posts/components/restore-revision-button";
import { isAppError } from "@/server/errors";
import { requireAdminPage } from "../../../_lib/guard";

export const metadata: Metadata = { title: "Revisions" };

const objectId = z.string().regex(/^[a-f0-9]{24}$/);
const paramsSchema = z.object({ from: lenient(objectId), to: lenient(objectId) });

const REASONS = { create: "Created", save: "Saved", restore: "Restored" } as const;

export default async function RevisionsPage({ params, searchParams }: PageProps<"/admin/posts/[id]/revisions">) {
  const { actor } = await requireAdminPage();
  const { id } = await params;
  const query = paramsSchema.parse(flattenSearchParams(await searchParams));

  let post, revisions;
  try {
    [post, revisions] = await Promise.all([getPostForEditor(actor, id), listRevisions(actor, id)]);
  } catch (err) {
    if (isAppError(err) && err.code === "NOT_FOUND") notFound();
    throw err;
  }

  // Default comparison: the previous revision against the latest.
  const toId = query.to ?? revisions[0]?.id;
  const fromId = query.from ?? revisions[1]?.id;
  let comparison: RevisionComparisonDTO | null = null;
  if (fromId && toId && fromId !== toId) {
    try {
      comparison = await compareRevisions(actor, id, fromId, toId);
    } catch (err) {
      if (!(isAppError(err) && err.code === "NOT_FOUND")) throw err;
    }
  }

  return (
    <>
      <PageHeader
        title="Revisions"
        description={
          <>
            <Link href={`/admin/posts/${id}`} className="underline underline-offset-4">
              {post.title}
            </Link>{" "}
            · every saved version, oldest kept. Restoring adds a new revision; history is never rewritten.
          </>
        }
      />
      <div className="grid gap-6 xl:grid-cols-[24rem_minmax(0,1fr)]">
        <Card>
          <CardHeader>
            <CardTitle as="h2">History</CardTitle>
            <CardDescription>Pick two revisions to compare.</CardDescription>
          </CardHeader>
          <CardContent>
            <form method="get" className="flex flex-col gap-3">
              <table className="w-full text-sm">
                <caption className="sr-only">Revisions, newest first</caption>
                <thead className="text-left text-xs text-muted-foreground">
                  <tr>
                    <th scope="col" className="pb-2 font-normal">
                      Old
                    </th>
                    <th scope="col" className="pb-2 font-normal">
                      New
                    </th>
                    <th scope="col" className="pb-2 font-normal">
                      Revision
                    </th>
                    <th scope="col" className="pb-2 font-normal">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {revisions.map((r) => (
                    <tr key={r.id} className="border-t align-top">
                      <td className="py-2 pr-2">
                        <input
                          type="radio"
                          name="from"
                          value={r.id}
                          defaultChecked={r.id === fromId}
                          aria-label={`Compare from revision ${r.number}`}
                          className="size-4 accent-primary"
                        />
                      </td>
                      <td className="py-2 pr-2">
                        <input
                          type="radio"
                          name="to"
                          value={r.id}
                          defaultChecked={r.id === toId}
                          aria-label={`Compare to revision ${r.number}`}
                          className="size-4 accent-primary"
                        />
                      </td>
                      <td className="py-2 pr-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-medium">#{r.number}</span>
                          {r.isHead && <Badge variant="secondary">Current</Badge>}
                          {r.isLive && <Badge>Live</Badge>}
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {REASONS[r.reason]}
                          {r.restoredFrom ? ` from #${r.restoredFrom}` : ""} by {r.by}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {formatDateTime(r.createdAt)} UTC · {formatNumber(r.wordCount)} words
                        </p>
                      </td>
                      <td className="py-2 text-right">
                        {post.can.restoreRevision && !r.isHead && (
                          <RestoreRevisionButton
                            postId={post.id}
                            revisionId={r.id}
                            number={r.number}
                            baseVersion={post.version}
                          />
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {revisions.length > 1 && (
                <Button type="submit" size="sm" variant="outline" className="self-start">
                  Compare
                </Button>
              )}
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle as="h2">
              {comparison ? `Changes from #${comparison.from.number} to #${comparison.to.number}` : "Changes"}
            </CardTitle>
            {comparison && (
              <CardDescription>
                #{comparison.from.number} by {comparison.from.by}, {formatDateTime(comparison.from.createdAt)} UTC → #
                {comparison.to.number} by {comparison.to.by}, {formatDateTime(comparison.to.createdAt)} UTC
              </CardDescription>
            )}
          </CardHeader>
          <CardContent className="flex flex-col gap-6">
            {!comparison ? (
              <p className="text-sm text-muted-foreground">
                {revisions.length < 2 ? "There is only one revision so far." : "Pick two different revisions."}
              </p>
            ) : (
              <>
                {comparison.fields.length > 0 && (
                  <table className="w-full text-sm">
                    <caption className="sr-only">Changed fields</caption>
                    <thead className="text-left text-xs text-muted-foreground">
                      <tr>
                        <th scope="col" className="pb-2 font-normal">
                          Field
                        </th>
                        <th scope="col" className="pb-2 font-normal">
                          Before
                        </th>
                        <th scope="col" className="pb-2 font-normal">
                          After
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {comparison.fields.map((f) => (
                        <tr key={f.label} className="border-t align-top">
                          <th scope="row" className="py-2 pr-3 text-left font-medium">
                            {f.label}
                          </th>
                          <td className="py-2 pr-3 break-words text-muted-foreground">{f.from || "—"}</td>
                          <td className="py-2 break-words">{f.to || "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                <section aria-labelledby="body-diff">
                  <h3 id="body-diff" className="mb-2 text-sm font-medium">
                    Body
                  </h3>
                  {comparison.body.every((p) => p.kind === "same") ? (
                    <p className="text-sm text-muted-foreground">No changes to the body.</p>
                  ) : (
                    <div className="max-h-[36rem] overflow-auto rounded-md border p-4 text-sm leading-relaxed whitespace-pre-wrap">
                      {comparison.body.map((part, i) =>
                        part.kind === "added" ? (
                          <ins key={i} className="bg-primary/15 no-underline decoration-primary underline-offset-2">
                            <span className="sr-only">[added: </span>
                            {part.value}
                            <span className="sr-only">]</span>
                          </ins>
                        ) : part.kind === "removed" ? (
                          <del key={i} className="bg-destructive/15 text-muted-foreground">
                            <span className="sr-only">[removed: </span>
                            {part.value}
                            <span className="sr-only">]</span>
                          </del>
                        ) : (
                          <span key={i}>{part.value}</span>
                        ),
                      )}
                    </div>
                  )}
                </section>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
