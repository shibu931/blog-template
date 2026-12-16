"use client";

import { toast } from "sonner";
import { FormError } from "@/components/shared/forms/form-error";
import { TextField } from "@/components/shared/forms/text-field";
import { useActionForm } from "@/components/shared/forms/use-action-form";
import { Button } from "@/components/ui/button";
import { FieldGroup } from "@/components/ui/field";
import { changePasswordSchema, PASSWORD_MIN } from "@/modules/users/shared";
import { changePasswordAction } from "../actions";

export function ChangePasswordForm() {
  const { form, onSubmit, formError, isPending } = useActionForm({
    schema: changePasswordSchema,
    action: changePasswordAction,
    defaultValues: { currentPassword: "", newPassword: "" },
    resetOnSuccess: true,
    onSuccess: () => toast.success("Password changed. Other sessions were signed out."),
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex max-w-md flex-col gap-6">
      <FormError message={formError} />
      <FieldGroup>
        <TextField
          control={form.control}
          name="currentPassword"
          label="Current password"
          type="password"
          autoComplete="current-password"
        />
        <TextField
          control={form.control}
          name="newPassword"
          label="New password"
          type="password"
          autoComplete="new-password"
          description={`At least ${PASSWORD_MIN} characters.`}
        />
      </FieldGroup>
      <div>
        <Button type="submit" disabled={isPending}>
          {isPending ? "Saving…" : "Change password"}
        </Button>
      </div>
    </form>
  );
}
