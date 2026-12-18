"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition, type ReactNode } from "react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateTime } from "@/lib/format";
import type { ActionResult } from "@/server/errors";
import {
  addPageToMenuAction,
  confirmPageReviewedAction,
  createStarterPagesAction,
  deletePageAction,
  publishPageAction,
  restorePageRevisionAction,
  unpublishPageAction,
} from "../actions";
import type { PageAdminDTO, PageStatus } from "../shared";

const STATUS_LABEL: Record<PageStatus, string> = {
  draft: "Draft",
  published: "Published",
  changed: "Published, with unpublished changes",
};

export function PageStatusBadge({ status }: { status: PageStatus }) {
  return (
    <Badge variant={status === "draft" ? "outline" : status === "changed" ? "secondary" : "default"}>
      {status === "changed" ? "Changed" : STATUS_LABEL[status]}
    </Badge>
  );
}

function useRun() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = <T,>(
    fn: () => Promise<ActionResult<T>>,
    done: string | ((data: T) => string),
    after?: (data: T) => void,
  ) =>
    start(async () => {
      const res = await fn();
      if (!res.ok) return void toast.error(res.error.message);
      toast.success(typeof done === "string" ? done : done(res.data));
      if (after) after(res.data);
      else router.refresh();
    });
  return { pending, run, router };
}

function Confirm({
  trigger,
  title,
  description,
  action,
  onConfirm,
}: {
  trigger: ReactNode;
  title: string;
  description: string;
  action: string;
  onConfirm: () => void;
}) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>{action}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Publishing, review, menus and revisions for one page (beside the editor). */
export function PagePanel({
  page,
  canPublish,
  canEditTheme,
}: {
  page: PageAdminDTO;
  canPublish: boolean;
  canEditTheme: boolean;
}) {
  const { pending, run, router } = useRun();
  const live = page.liveSlug !== null;

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle as="h2">Status</CardTitle>
          <CardDescription>{STATUS_LABEL[page.status]}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          {live && (
            <p>
              Live at{" "}
              <Link href={`/${page.liveSlug}`} target="_blank" className="font-medium underline underline-offset-4">
                /{page.liveSlug}
              </Link>
              {page.liveSlug !== page.slug && <> (moves to /{page.slug} when you publish)</>}
            </p>
          )}
          {page.needsReview && (
            <div role="note" className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3">
              <p className="font-medium">Needs checking before it goes live</p>
              <p className="mt-1 text-muted-foreground">
                This privacy policy is a template, not legal advice. Fill in the bracketed parts and have it checked by
                someone qualified for the places your readers live.
              </p>
              {canPublish && (
                <Confirm
                  trigger={
                    <Button type="button" size="sm" variant="outline" className="mt-3" disabled={pending}>
                      It has been checked
                    </Button>
                  }
                  title="Confirm the policy was checked?"
                  description="You confirm the bracketed parts are filled in and the text was reviewed for your site. You can then publish it."
                  action="Confirm"
                  onConfirm={() => run(() => confirmPageReviewedAction({ id: page.id }), "Marked as checked.")}
                />
              )}
            </div>
          )}
          {canPublish && <p className="text-muted-foreground">Publishing uses the last saved draft.</p>}
          {canPublish && (
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                disabled={pending || page.needsReview || page.status === "published"}
                onClick={() =>
                  run(
                    () => publishPageAction({ id: page.id }),
                    (d) => `Published at /${d.slug}.`,
                  )
                }
              >
                {live ? "Publish changes" : "Publish"}
              </Button>
              {live && (
                <Confirm
                  trigger={
                    <Button type="button" variant="outline" disabled={pending}>
                      Unpublish
                    </Button>
                  }
                  title="Take this page off the site?"
                  description={`/${page.liveSlug} will show "not found" until you publish again. Menu links to it are not removed.`}
                  action="Unpublish"
                  onConfirm={() => run(() => unpublishPageAction({ id: page.id }), "Page unpublished.")}
                />
              )}
            </div>
          )}
          {(canPublish || !live) && (
            <Confirm
              trigger={
                <Button type="button" variant="ghost" className="self-start text-destructive" disabled={pending}>
                  Delete page
                </Button>
              }
              title="Delete this page?"
              description="The page and its revisions are removed for good. Menu links to it are not removed."
              action="Delete"
              onConfirm={() =>
                run(
                  () => deletePageAction({ id: page.id }),
                  "Page deleted.",
                  () => router.push("/admin/pages"),
                )
              }
            />
          )}
        </CardContent>
      </Card>

      {canEditTheme && (
        <Card>
          <CardHeader>
            <CardTitle as="h2">Menus</CardTitle>
            <CardDescription>
              Adds a link to the theme draft. Publish the theme to show it.
              {!live && " Publish the page first."}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={pending || !live}
              onClick={() =>
                run(
                  () => addPageToMenuAction({ id: page.id, target: "header" }),
                  (d) => (d.added ? "Added to the header menu draft." : "The header menu already links here."),
                )
              }
            >
              Add to header menu
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={pending || !live}
              onClick={() =>
                run(
                  () => addPageToMenuAction({ id: page.id, target: "footer" }),
                  (d) => (d.added ? "Added to the footer links draft." : "The footer already links here."),
                )
              }
            >
              Add to footer
            </Button>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle as="h2">Published versions</CardTitle>
          <CardDescription>Restoring copies a version into the editor; publish to make it live.</CardDescription>
        </CardHeader>
        <CardContent>
          {page.revisions.length === 0 ? (
            <p className="text-sm text-muted-foreground">Not published yet.</p>
          ) : (
            <ul className="flex flex-col divide-y text-sm">
              {page.revisions.map((r) => (
                <li key={r.revision} className="flex items-center justify-between gap-3 py-2">
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate font-medium">
                      Version {r.revision}: {r.title}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {formatDateTime(r.publishedAt)} · /{r.slug}
                    </span>
                  </span>
                  <Confirm
                    trigger={
                      <Button type="button" size="sm" variant="outline" disabled={pending}>
                        Restore<span className="sr-only"> version {r.revision}</span>
                      </Button>
                    }
                    title={`Restore version ${r.revision}?`}
                    description="It replaces the text in the editor, including unsaved changes. The live page changes only when you publish."
                    action="Restore"
                    onConfirm={() =>
                      run(
                        () => restorePageRevisionAction({ id: page.id, revision: r.revision }),
                        `Version ${r.revision} restored to the editor.`,
                      )
                    }
                  />
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

/** Creates About, Contact and Privacy drafts that don't exist yet. */
export function StarterPagesButton() {
  const { pending, run } = useRun();
  return (
    <Button
      type="button"
      variant="outline"
      disabled={pending}
      onClick={() =>
        run(
          () => createStarterPagesAction({}),
          (d) =>
            d.created.length === 0
              ? "About, Contact and Privacy already exist."
              : `Created ${d.created.length} draft${d.created.length === 1 ? "" : "s"}.`,
        )
      }
    >
      Add About, Contact and Privacy
    </Button>
  );
}
