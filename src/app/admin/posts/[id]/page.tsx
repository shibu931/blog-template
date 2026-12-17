import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/shared/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { isAppError } from "@/server/errors";
import { RIGHTS_LABELS, RIGHTS_STATUSES, type RightsStatus } from "@/modules/importer/shared";
import { getAutosave, getPostForEditor, STATUS_LABELS, type PostEditorDTO } from "@/modules/posts";
import { can, type Actor } from "@/modules/rbac";
import { getEditorMode } from "@/modules/users";
import { EditorialNotes } from "@/modules/posts/components/editorial-notes";
import { PostForm } from "@/modules/posts/components/post-form";
import { WorkflowPanel } from "@/modules/posts/components/workflow-panel";
import { requireAdminPage } from "../../_lib/guard";
import { categoryOptions } from "../_lib";

export const metadata: Metadata = { title: "Edit post" };

async function load(actor: Actor, id: string): Promise<PostEditorDTO> {
  try {
    return await getPostForEditor(actor, id);
  } catch (err) {
    if (isAppError(err) && err.code === "NOT_FOUND") notFound();
    throw err;
  }
}

/** Why the form is read-only, in the reader's terms. */
function lockReason(post: PostEditorDTO): string | null {
  if (post.can.edit) return null;
  if (post.deletedAt) return "This post is in the trash. Restore it to edit.";
  switch (post.status) {
    case "pending_review":
      return post.isOwner
        ? "The post is waiting for review. Withdraw the submission to make changes."
        : "The post is waiting for review. Approve it or request changes.";
    case "scheduled":
      return "The post is scheduled. Cancel the schedule to make changes.";
    case "archived":
      return "The post is archived. Restore it as a draft to edit.";
    case "flagged":
      return "The post is on hold by moderation.";
    default:
      return `You can't edit this post while it is “${STATUS_LABELS[post.status].toLowerCase()}”.`;
  }
}

export default async function EditPostPage({ params }: PageProps<"/admin/posts/[id]">) {
  // The guard runs first: it makes the render request-time before any database access.
  const { actor } = await requireAdminPage();
  const { id } = await params;
  const [post, categories, mode, recovery] = await Promise.all([
    load(actor, id),
    categoryOptions(),
    getEditorMode(actor.userId),
    getAutosave(actor, id).catch(() => null),
  ]);
  const locked = lockReason(post);

  return (
    <>
      <PageHeader
        title={post.title}
        description={
          <>
            <Link href="/admin/posts" className="underline underline-offset-4">
              Posts
            </Link>{" "}
            · {post.derived.wordCount.toLocaleString("en-US")} words · {post.derived.readingTimeMin} min read
          </>
        }
        actions={
          <Button asChild size="sm" variant="outline">
            <Link href={`/admin/posts/${post.id}/preview`}>Site preview</Link>
          </Button>
        }
      />
      {post.provenance && !post.provenance.publishable && (
        <Alert>
          <AlertTitle>Imported story: publishing blocked</AlertTitle>
          <AlertDescription>
            <p>
              Rights status:{" "}
              {RIGHTS_STATUSES.includes(post.provenance.rightsStatus as RightsStatus)
                ? RIGHTS_LABELS[post.provenance.rightsStatus as RightsStatus]
                : post.provenance.rightsStatus}
              . It can be edited and reviewed, but not published or scheduled until a Super Admin verifies the rights.{" "}
              {can(actor, "importer.manage") && (
                <Link href={`/admin/importer/${post.provenance.importId}`} className="underline underline-offset-4">
                  Manage rights
                </Link>
              )}
            </p>
          </AlertDescription>
        </Alert>
      )}
      {locked && (
        <Alert>
          <AlertTitle>Read-only</AlertTitle>
          <AlertDescription>{locked}</AlertDescription>
        </Alert>
      )}
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <PostForm
          key={post.id}
          categories={categories}
          edit={{ id: post.id, version: post.version }}
          readOnly={!post.can.edit}
          initialMode={mode}
          recovery={recovery}
          canHtmlBlock={can(actor, "post.htmlBlock")}
          initial={{
            title: post.title,
            subtitle: post.subtitle,
            slug: post.slug,
            excerpt: post.excerpt,
            doc: post.doc,
            categoryId: post.categoryId,
            tagIds: post.tags.map((t) => t.id),
            visibility: post.visibility,
            featuredMediaId: post.featuredMediaId,
            seo: post.seo,
            source: post.source,
            series: post.series,
            contentWarnings: post.contentWarnings,
          }}
          initialTags={post.tags}
        />
        <aside className="flex flex-col gap-6" aria-label="Workflow">
          <WorkflowPanel post={post} />
          <EditorialNotes postId={post.id} notes={post.notes} canAdd={post.can.addNote} />
        </aside>
      </div>
    </>
  );
}
