"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, FieldContent, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { updateCommentSettingsAction } from "@/modules/settings/actions";

type Moderation = "first" | "all" | "none";
const MODES: { value: Moderation; label: string }[] = [
  { value: "first", label: "Review each person's first comment" },
  { value: "all", label: "Review every comment" },
  { value: "none", label: "Publish immediately" },
];

export function CommentSettingsForm(initial: { enabled: boolean; moderation: Moderation; maxLinks: number }) {
  const [enabled, setEnabled] = useState(initial.enabled);
  const [moderation, setModeration] = useState<Moderation>(initial.moderation);
  const [maxLinks, setMaxLinks] = useState(String(initial.maxLinks));
  const [isPending, startTransition] = useTransition();
  const router = useRouter();
  const enabledId = useId();
  const modeId = useId();
  const linksId = useId();
  const links = Number(maxLinks);
  const invalid = !Number.isInteger(links) || links < 0 || links > 10;
  const unchanged = enabled === initial.enabled && moderation === initial.moderation && links === initial.maxLinks;

  const save = () =>
    startTransition(async () => {
      const result = await updateCommentSettingsAction({ enabled, moderation, maxLinks: links });
      if (!result.ok) return void toast.error(result.error.message);
      toast.success("Settings saved.");
      router.refresh();
    });

  return (
    <div className="flex flex-col gap-4">
      <Field orientation="horizontal">
        <Switch id={enabledId} checked={enabled} onCheckedChange={setEnabled} />
        <FieldContent>
          <FieldLabel htmlFor={enabledId}>Allow comments</FieldLabel>
          <FieldDescription>When off, readers can&apos;t post; existing comments stay visible.</FieldDescription>
        </FieldContent>
      </Field>
      <Field>
        <FieldLabel htmlFor={modeId}>Moderation</FieldLabel>
        <select
          id={modeId}
          value={moderation}
          onChange={(e) => setModeration(e.target.value as Moderation)}
          className="h-9 rounded-md border bg-background px-2 text-sm"
        >
          {MODES.map((m) => (
            <option key={m.value} value={m.value}>
              {m.label}
            </option>
          ))}
        </select>
      </Field>
      <Field>
        <FieldLabel htmlFor={linksId}>Links allowed before review</FieldLabel>
        <Input
          id={linksId}
          type="number"
          min={0}
          max={10}
          value={maxLinks}
          onChange={(e) => setMaxLinks(e.target.value)}
          className="w-24"
        />
        <FieldDescription>Comments with more links than this are held for a moderator.</FieldDescription>
      </Field>
      <Button onClick={save} disabled={isPending || unchanged || invalid} className="self-start">
        {isPending ? "Saving…" : "Save"}
      </Button>
    </div>
  );
}
