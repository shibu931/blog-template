"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { markCommentSpamAction, resolveItemAction } from "../actions";

/** Decision buttons for one queue item. Permissions are re-checked on the server. */
export function ItemActions({
  id,
  subjectType,
  canDecide,
  canModerateComments,
}: {
  id: string;
  subjectType: "post" | "comment" | "user";
  canDecide: boolean;
  canModerateComments: boolean;
}) {
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();
  const router = useRouter();

  if (!canDecide) return <p className="text-xs text-muted-foreground">You can view this queue but not decide.</p>;

  const run = (decision: "dismiss" | "false_positive" | "resolve" | "escalate", done: string) =>
    start(async () => {
      const res = await resolveItemAction({ id, decision, note });
      if (!res.ok) return void toast.error(res.error.message);
      toast.success(done);
      router.refresh();
    });

  const spam = () =>
    start(async () => {
      const res = await markCommentSpamAction({ id, note });
      if (!res.ok) return void toast.error(res.error.message);
      toast.success("Marked as spam.");
      router.refresh();
    });

  return (
    <div className="flex flex-col gap-2">
      <Input
        aria-label="Note (optional)"
        placeholder="Note for the record (optional)"
        maxLength={1000}
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      <div className="flex flex-wrap gap-2">
        {subjectType === "comment" && canModerateComments && (
          <Button type="button" size="sm" variant="destructive" disabled={pending} onClick={spam}>
            Mark as spam
          </Button>
        )}
        <Button type="button" size="sm" disabled={pending} onClick={() => run("resolve", "Marked as handled.")}>
          Mark handled
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={pending}
          onClick={() => run("false_positive", "Marked as a false positive.")}
        >
          False positive
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={pending}
          onClick={() => run("dismiss", "Dismissed.")}
        >
          Dismiss
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={pending}
          onClick={() => run("escalate", "Escalated.")}
        >
          Escalate
        </Button>
      </div>
    </div>
  );
}
