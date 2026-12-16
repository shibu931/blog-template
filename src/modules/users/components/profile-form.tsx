"use client";

import { toast } from "sonner";
import { FormError } from "@/components/shared/forms/form-error";
import { TextField } from "@/components/shared/forms/text-field";
import { useActionForm } from "@/components/shared/forms/use-action-form";
import { Button } from "@/components/ui/button";
import { FieldGroup } from "@/components/ui/field";
import { updateProfileAction } from "../actions";
import { updateProfileSchema } from "../schemas";

export function ProfileForm({ name }: { name: string }) {
  const { form, onSubmit, formError, isPending } = useActionForm({
    schema: updateProfileSchema,
    action: updateProfileAction,
    defaultValues: { name },
    onSuccess: () => toast.success("Profile saved."),
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex max-w-md flex-col gap-6">
      <FormError message={formError} />
      <FieldGroup>
        <TextField control={form.control} name="name" label="Name" autoComplete="name" />
      </FieldGroup>
      <div>
        <Button type="submit" disabled={isPending || !form.formState.isDirty}>
          {isPending ? "Saving…" : "Save"}
        </Button>
      </div>
    </form>
  );
}
