"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, FieldContent, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import { updateAnalyticsSettingsAction } from "@/modules/settings/actions";

export function AnalyticsSettingsForm({ enabled: initial }: { enabled: boolean }) {
  const [enabled, setEnabled] = useState(initial);
  const [isPending, startTransition] = useTransition();
  const router = useRouter();
  const id = useId();

  const save = () =>
    startTransition(async () => {
      const result = await updateAnalyticsSettingsAction({ enabled });
      if (!result.ok) return void toast.error(result.error.message);
      toast.success("Settings saved.");
      router.refresh();
    });

  return (
    <div className="flex flex-col gap-4">
      <Field orientation="horizontal">
        <Switch id={id} checked={enabled} onCheckedChange={setEnabled} />
        <FieldContent>
          <FieldLabel htmlFor={id}>Collect visitor statistics</FieldLabel>
          <FieldDescription>
            Cookie-free and first-party: no IP addresses or user agents are stored, bots and visitors who send Do Not
            Track are skipped. Turning it off keeps existing data.
          </FieldDescription>
        </FieldContent>
      </Field>
      <Button onClick={save} disabled={isPending || enabled === initial} className="self-start">
        {isPending ? "Saving…" : "Save"}
      </Button>
    </div>
  );
}
