"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, FieldContent, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import { updateAuthSettingsAction } from "@/modules/settings/actions";

export function AuthSettingsForm({ registrationOpen }: { registrationOpen: boolean }) {
  const [open, setOpen] = useState(registrationOpen);
  const [isPending, startTransition] = useTransition();
  const router = useRouter();
  const id = useId();

  const save = () =>
    startTransition(async () => {
      const result = await updateAuthSettingsAction({ registrationOpen: open });
      if (!result.ok) return void toast.error(result.error.message);
      toast.success("Settings saved.");
      router.refresh();
    });

  return (
    <div className="flex flex-col gap-4">
      <Field orientation="horizontal">
        <Switch id={id} checked={open} onCheckedChange={setOpen} />
        <FieldContent>
          <FieldLabel htmlFor={id}>Allow sign-ups</FieldLabel>
          <FieldDescription>
            When off, visitors cannot create accounts and the sign-up page says registration is closed. Existing
            accounts are not affected.
          </FieldDescription>
        </FieldContent>
      </Field>
      <Button onClick={save} disabled={isPending || open === registrationOpen} className="self-start">
        {isPending ? "Saving…" : "Save"}
      </Button>
    </div>
  );
}
