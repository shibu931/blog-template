"use client";

import { useRouter } from "next/navigation";
import { useEffect, useTransition } from "react";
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
import { deleteMessageAction, updateMessageAction } from "../actions";
import type { MessageDTO } from "../shared";

type Update = "unread" | "archive" | "unarchive" | "spam" | "not-spam";

/** Buttons on an open message. Archive, spam and delete need `message.manage`. */
export function MessageActions({ message, canManage }: { message: MessageDTO; canManage: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const update = (action: Update, done: string, back = true) =>
    start(async () => {
      const res = await updateMessageAction({ id: message.id, action });
      if (!res.ok) return void toast.error(res.error.message);
      toast.success(done);
      if (back) router.push("/admin/messages");
      else router.refresh();
    });

  return (
    <div className="flex flex-wrap gap-2">
      <Button asChild>
        <a href={`mailto:${message.email}?subject=${encodeURIComponent(`Re: ${message.subject || "your message"}`)}`}>
          Reply by email
        </a>
      </Button>
      <Button type="button" variant="outline" disabled={pending} onClick={() => update("unread", "Marked as unread.")}>
        Mark as unread
      </Button>
      {canManage && (
        <>
          {message.status === "archived" ? (
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => update("unarchive", "Moved to the inbox.")}
            >
              Move to inbox
            </Button>
          ) : (
            <Button type="button" variant="outline" disabled={pending} onClick={() => update("archive", "Archived.")}>
              Archive
            </Button>
          )}
          {message.spam ? (
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => update("not-spam", "Moved to the inbox.")}
            >
              Not spam
            </Button>
          ) : (
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => update("spam", "Marked as spam.")}
            >
              Spam
            </Button>
          )}
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button type="button" variant="ghost" className="text-destructive" disabled={pending}>
                Delete
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete this message?</AlertDialogTitle>
                <AlertDialogDescription>It is removed for good.</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  onClick={() =>
                    start(async () => {
                      const res = await deleteMessageAction({ id: message.id });
                      if (!res.ok) return void toast.error(res.error.message);
                      toast.success("Message deleted.");
                      router.push("/admin/messages");
                    })
                  }
                >
                  Delete
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </>
      )}
    </div>
  );
}

/** Marks an unread message read once it is shown (not on prefetch). */
export function MarkRead({ id }: { id: string }) {
  useEffect(() => {
    void updateMessageAction({ id, action: "read" });
  }, [id]);
  return null;
}
