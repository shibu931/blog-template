import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/shared/page-header";
import { TextDiff } from "@/components/shared/text-diff";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { compareImportWithDraft, getImport } from "@/modules/importer";
import { STATUS_LABELS, type PostStatus } from "@/modules/posts";
import { isAppError } from "@/server/errors";
import { requireAdminPage } from "../../../_lib/guard";

export const metadata: Metadata = { title: "Compare with draft" };

const n = (v: number) => v.toLocaleString("en-US");

/** The raw extraction (kept unchanged) against the draft's current working copy. */
export default async function CompareImportPage({ params }: PageProps<"/admin/importer/[id]/compare">) {
  const { actor } = await requireAdminPage("importer.manage");
  const { id } = await params;
  let item, comparison;
  try {
    [item, comparison] = await Promise.all([getImport(actor, id), compareImportWithDraft(actor, id)]);
  } catch (err) {
    if (isAppError(err) && err.code === "NOT_FOUND") notFound();
    throw err;
  }
  const unchanged = comparison?.parts.every((p) => p.kind === "same") ?? false;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Compare with draft"
        description={
          <>
            <Link href={`/admin/importer/${id}`} className="underline underline-offset-4">
              {item.metadata?.title ?? "Import details"}
            </Link>
            {comparison && <> · draft “{comparison.postTitle}”</>}
          </>
        }
        actions={
          comparison && (
            <div className="flex gap-2">
              <Button asChild size="sm" variant="outline">
                <Link href={`/admin/posts/${comparison.postId}/preview`}>Site preview</Link>
              </Button>
              <Button asChild size="sm">
                <Link href={`/admin/posts/${comparison.postId}`}>Edit draft</Link>
              </Button>
            </div>
          )
        }
      />
      {!comparison ? (
        <Alert>
          <AlertTitle>Nothing to compare</AlertTitle>
          <AlertDescription>
            {item.postId
              ? "The draft created from this import no longer exists, or its extracted text is missing."
              : "No draft has been created from this import yet."}
          </AlertDescription>
        </Alert>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle as="h2">Extracted text → current draft</CardTitle>
            <CardDescription>
              Status: {STATUS_LABELS[comparison.postStatus as PostStatus] ?? comparison.postStatus}. Extracted{" "}
              {n(comparison.rawWords)} words; the draft has {n(comparison.draftWords)}.
              {!unchanged && comparison.granularity && (
                <>
                  {" "}
                  {n(comparison.addedWords)} words added, {n(comparison.removedWords)} removed.
                </>
              )}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {comparison.granularity === null ? (
              <p className="text-sm text-muted-foreground">
                The texts are too different to compare quickly. Open the extracted text and the draft side by side
                instead.
              </p>
            ) : unchanged ? (
              <p className="text-sm text-muted-foreground">The draft text is unchanged from the extraction.</p>
            ) : (
              <>
                {comparison.granularity === "paragraph" && (
                  <p className="text-sm text-muted-foreground">
                    Shown by paragraph: the changes are too many to compare word by word.
                  </p>
                )}
                <TextDiff parts={comparison.parts} label="Changes" />
              </>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
