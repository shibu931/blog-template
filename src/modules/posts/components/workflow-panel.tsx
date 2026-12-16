"use client";

import { ExternalLink } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";
import { RelativeTime } from "@/components/shared/relative-time";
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
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { formatDateTime } from "@/lib/format";
import { deletePostAction, restorePostAction, transitionPostAction } from "../actions";
import type { TransitionInput, WorkflowAction } from "../schemas";
import type { PostEditorDTO } from "../shared";
import { PostStatusBadge } from "./status-badge";

interface ActionSpec {
  label: (post: PostEditorDTO) => string;
  variant?: "default" | "outline" | "destructive" | "secondary";
  /** Opens a dialog first. */
  dialog?: {
    title: string;
    description: (post: PostEditorDTO) => string;
    note?: "required" | "optional";
    noteLabel?: string;
    date?: boolean;
    confirm: string;
  };
}

const SPECS: Record<WorkflowAction, ActionSpec> = {
  submit: {
    label: () => "Submit for review",
    dialog: {
      title: "Submit for review",
      description: () => "A moderator will review the post. You can withdraw it until they decide.",
      note: "optional",
      noteLabel: "Note for the reviewer (optional)",
      confirm: "Submit",
    },
  },
  withdraw: { label: () => "Withdraw submission", variant: "outline" },
  approve: {
    label: (p) => (p.settings.publishOnApprove ? "Approve and publish" : "Approve"),
    dialog: {
      title: "Approve",
      description: (p) =>
        p.settings.publishOnApprove
          ? "The post goes live immediately."
          : "The author (or an editor) can then publish or schedule it.",
      note: "optional",
      noteLabel: "Note for the author (optional)",
      confirm: "Approve",
    },
  },
  reject: {
    label: () => "Request changes",
    variant: "outline",
    dialog: {
      title: "Request changes",
      description: () => "The post goes back to the author with your note.",
      note: "required",
      noteLabel: "What should change?",
      confirm: "Send back",
    },
  },
  publish: {
    label: (p) => (p.live ? "Publish changes" : "Publish now"),
    dialog: {
      title: "Publish",
      description: (p) =>
        p.live
          ? "Readers will see the current version of the post instead of the one published before."
          : "The post becomes visible to readers now.",
      confirm: "Publish",
    },
  },
  schedule: {
    label: () => "Schedule…",
    variant: "outline",
    dialog: {
      title: "Schedule publication",
      description: () => "The post becomes visible to readers at this time. You can cancel until then.",
      date: true,
      confirm: "Schedule",
    },
  },
  unschedule: {
    label: () => "Cancel schedule",
    variant: "outline",
    dialog: {
      title: "Cancel scheduled publication",
      description: () => "The post returns to approved and will not go live.",
      confirm: "Cancel schedule",
    },
  },
  archive: {
    label: () => "Archive",
    variant: "outline",
    dialog: {
      title: "Archive post",
      description: (p) =>
        p.live ? "Readers will no longer see it. You can restore it as a draft later." : "It moves out of your drafts.",
      confirm: "Archive",
    },
  },
  unarchive: { label: () => "Restore as draft", variant: "outline" },
  flag: {
    label: () => "Flag",
    variant: "destructive",
    dialog: {
      title: "Flag post",
      description: () => "Hides the post from readers until the flag is lifted. The author is notified.",
      note: "required",
      noteLabel: "Reason",
      confirm: "Flag",
    },
  },
  unflag: {
    label: () => "Lift flag",
    variant: "outline",
    dialog: {
      title: "Lift flag",
      description: () => "The post returns to the state it was in before it was flagged.",
      note: "optional",
      noteLabel: "Note (optional)",
      confirm: "Lift flag",
    },
  },
};

const ORDER: WorkflowAction[] = [
  "publish",
  "approve",
  "submit",
  "schedule",
  "reject",
  "withdraw",
  "unschedule",
  "unflag",
  "unarchive",
  "archive",
  "flag",
];

/** Local "YYYY-MM-DDTHH:mm" for <input type="datetime-local">, an hour from now. */
function defaultLocalDateTime(): string {
  const d = new Date(Date.now() + 3_600_000);
  d.setMinutes(0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function WorkflowPanel({ post }: { post: PostEditorDTO }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [open, setOpen] = useState<WorkflowAction | null>(null);
  const [note, setNote] = useState("");
  const [when, setWhen] = useState("");
  const [error, setError] = useState<string | null>(null);
  const noteId = useId();
  const whenId = useId();

  const run = (action: WorkflowAction) =>
    startTransition(async () => {
      setError(null);
      let input: TransitionInput;
      if (action === "schedule") {
        const at = new Date(when);
        if (!when || Number.isNaN(at.getTime())) return setError("Pick a date and time.");
        input = { id: post.id, action, scheduledAt: at };
      } else if (
        action === "reject" ||
        action === "flag" ||
        action === "submit" ||
        action === "approve" ||
        action === "unflag"
      ) {
        input = { id: post.id, action, note } as TransitionInput;
      } else {
        input = { id: post.id, action } as TransitionInput;
      }
      const result = await transitionPostAction(input);
      if (!result.ok) {
        const fe = result.error.fieldErrors;
        return setError(fe?.note?.[0] ?? fe?.scheduledAt?.[0] ?? result.error.message);
      }
      setOpen(null);
      setNote("");
      toast.success(`Done: ${SPECS[action].label(post).replace("…", "")}.`);
      router.refresh();
    });

  const start = (action: WorkflowAction) => {
    setError(null);
    setNote("");
    if (action === "schedule") setWhen(defaultLocalDateTime());
    if (SPECS[action].dialog) setOpen(action);
    else run(action);
  };

  const actions = ORDER.filter((a) => post.actions.includes(a));
  const spec = open ? SPECS[open] : null;
  const scheduledLocal = when ? new Date(when) : null;

  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">Status</CardTitle>
        <CardDescription className="flex flex-wrap items-center gap-2">
          <PostStatusBadge status={post.effectiveStatus} />
          {post.deletedAt && <span>In the trash</span>}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 text-sm">
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5">
          <dt className="text-muted-foreground">Author</dt>
          <dd>{post.author?.displayName ?? "Unknown"}</dd>
          {post.live && (
            <>
              <dt className="text-muted-foreground">Published</dt>
              <dd>{formatDateTime(post.live.publishedAt)} UTC</dd>
            </>
          )}
          {post.scheduledAt && post.effectiveStatus === "scheduled" && (
            <>
              <dt className="text-muted-foreground">Goes live</dt>
              <dd>{formatDateTime(post.scheduledAt)} UTC</dd>
            </>
          )}
          <dt className="text-muted-foreground">Updated</dt>
          <dd>
            <RelativeTime date={post.updatedAt} />
          </dd>
          <dt className="text-muted-foreground">Revisions</dt>
          <dd>
            <Link href={`/admin/posts/${post.id}/revisions`} className="underline underline-offset-4">
              {post.revisionCount} {post.revisionCount === 1 ? "revision" : "revisions"}
            </Link>
          </dd>
        </dl>

        {post.live?.isPublic && (
          <div className="flex flex-col gap-1">
            <Link
              href={`/content/${post.live.slug}`}
              className="inline-flex items-center gap-1 font-medium underline underline-offset-4"
              target="_blank"
            >
              View live post <ExternalLink aria-hidden className="size-3.5" />
              <span className="sr-only">(opens in a new tab)</span>
            </Link>
            {!post.live.matchesWorkingCopy && (
              <p className="text-muted-foreground">Readers see an earlier version. Your latest changes are not live.</p>
            )}
          </div>
        )}

        {actions.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {actions.map((a) => (
              <Button
                key={a}
                type="button"
                size="sm"
                variant={SPECS[a].variant ?? "default"}
                disabled={isPending}
                onClick={() => start(a)}
              >
                {SPECS[a].label(post)}
              </Button>
            ))}
          </div>
        )}
        {error && !open && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}

        {(post.can.delete || post.can.restoreFromTrash) && (
          <div className="flex flex-wrap gap-2 border-t pt-4">
            {post.can.delete && <DeleteButton post={post} />}
            {post.can.restoreFromTrash && <RestoreFromTrashButton id={post.id} />}
          </div>
        )}
      </CardContent>

      <Dialog open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        {spec?.dialog && open && (
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{spec.dialog.title}</DialogTitle>
              <DialogDescription>{spec.dialog.description(post)}</DialogDescription>
            </DialogHeader>
            <form
              className="flex flex-col gap-4"
              onSubmit={(e) => {
                e.preventDefault();
                run(open);
              }}
            >
              {spec.dialog.note && (
                <Field data-invalid={!!error || undefined}>
                  <FieldLabel htmlFor={noteId}>{spec.dialog.noteLabel}</FieldLabel>
                  <Textarea
                    id={noteId}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    rows={4}
                    maxLength={1000}
                    required={spec.dialog.note === "required"}
                  />
                </Field>
              )}
              {spec.dialog.date && (
                <Field data-invalid={!!error || undefined}>
                  <FieldLabel htmlFor={whenId}>Date and time (your time zone)</FieldLabel>
                  <Input
                    id={whenId}
                    type="datetime-local"
                    value={when}
                    onChange={(e) => setWhen(e.target.value)}
                    required
                  />
                  {scheduledLocal && !Number.isNaN(scheduledLocal.getTime()) && (
                    <FieldDescription>{formatDateTime(scheduledLocal.toISOString())} UTC</FieldDescription>
                  )}
                </Field>
              )}
              {error && <FieldError>{error}</FieldError>}
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setOpen(null)}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={isPending}
                  variant={spec.variant === "destructive" ? "destructive" : "default"}
                >
                  {isPending ? "Working…" : spec.dialog.confirm}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        )}
      </Dialog>
    </Card>
  );
}

function DeleteButton({ post }: { post: PostEditorDTO }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const remove = () =>
    startTransition(async () => {
      const result = await deletePostAction({ id: post.id });
      if (!result.ok) return void toast.error(result.error.message);
      toast.success("Moved to the trash.");
      router.push("/admin/posts");
    });
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button type="button" size="sm" variant="destructive" disabled={isPending}>
          Move to trash
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Move “{post.title}” to the trash?</AlertDialogTitle>
          <AlertDialogDescription>
            {post.live?.isPublic ? "It disappears from the site immediately. " : ""}
            An administrator can restore it as a draft.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={remove}>
            Move to trash
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function RestoreFromTrashButton({ id }: { id: string }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      disabled={isPending}
      onClick={() =>
        startTransition(async () => {
          const result = await restorePostAction({ id });
          if (!result.ok) return void toast.error(result.error.message);
          toast.success("Restored as a draft.");
          router.refresh();
        })
      }
    >
      Restore from trash
    </Button>
  );
}
