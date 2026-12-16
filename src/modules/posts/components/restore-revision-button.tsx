"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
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
import { Button } from "@/components/ui/button";
import { restoreRevisionAction } from "../actions";

export function RestoreRevisionButton({
  postId,
  revisionId,
  number,
  baseVersion,
}: {
  postId: string;
  revisionId: string;
  number: number;
  baseVersion: number;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const restore = () =>
    startTransition(async () => {
      const result = await restoreRevisionAction({ id: postId, revisionId, baseVersion });
      if (!result.ok) return void toast.error(result.error.message);
      toast.success(`Revision ${number} restored as a new revision.`);
      router.push(`/admin/posts/${postId}`);
    });
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button type="button" size="sm" variant="outline" disabled={isPending}>
          Restore
          <span className="sr-only"> revision {number}</span>
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Restore revision {number}?</AlertDialogTitle>
          <AlertDialogDescription>
            The post&apos;s content is replaced by this revision, recorded as a new revision. Nothing in the history is
            lost, and the live version does not change until the post is published again.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={restore}>Restore</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
