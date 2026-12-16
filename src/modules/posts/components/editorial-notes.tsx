"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";
import { RelativeTime } from "@/components/shared/relative-time";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { addEditorialNoteAction } from "../actions";
import type { EditorialNoteDTO } from "../shared";

const KIND_LABELS: Record<EditorialNoteDTO["kind"], string> = {
  note: "Note",
  submit: "Submitted",
  approve: "Approved",
  reject: "Changes requested",
  flag: "Flagged",
  unflag: "Flag lifted",
};

/** Internal conversation about a post between its author and editors. Never public. */
export function EditorialNotes({
  postId,
  notes,
  canAdd,
}: {
  postId: string;
  notes: EditorialNoteDTO[];
  canAdd: boolean;
}) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const id = useId();

  const add = () =>
    startTransition(async () => {
      setError(null);
      const result = await addEditorialNoteAction({ id: postId, text });
      if (!result.ok) return setError(result.error.fieldErrors?.text?.[0] ?? result.error.message);
      setText("");
      toast.success("Note added.");
      router.refresh();
    });

  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">Editorial notes</CardTitle>
        <CardDescription>Visible to the author and editors only.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {canAdd && (
          <form
            className="flex flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              add();
            }}
          >
            <Field data-invalid={!!error || undefined}>
              <FieldLabel htmlFor={id}>Add a note</FieldLabel>
              <Textarea id={id} value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={1000} />
              {error && <FieldError>{error}</FieldError>}
            </Field>
            <Button
              type="submit"
              size="sm"
              variant="outline"
              className="self-start"
              disabled={isPending || !text.trim()}
            >
              {isPending ? "Adding…" : "Add note"}
            </Button>
          </form>
        )}
        {notes.length === 0 ? (
          <p className="text-sm text-muted-foreground">No notes yet.</p>
        ) : (
          <ol className="flex flex-col gap-3">
            {notes.map((n) => (
              <li key={n.id} className="rounded-md border p-3 text-sm">
                <p className="mb-1 flex flex-wrap items-baseline gap-x-2 text-xs text-muted-foreground">
                  <span className="font-medium text-foreground">{n.by}</span>
                  <span>{KIND_LABELS[n.kind]}</span>
                  <RelativeTime date={n.at} />
                </p>
                <p className="break-words whitespace-pre-wrap">{n.text}</p>
              </li>
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}
