"use client";

import { FormError } from "@/components/shared/forms/form-error";
import { TextField } from "@/components/shared/forms/text-field";
import { useActionForm } from "@/components/shared/forms/use-action-form";
import { Button } from "@/components/ui/button";
import { FieldGroup } from "@/components/ui/field";
import { PASSWORD_MIN, resetPasswordSchema } from "@/modules/users/shared";
import { resetPasswordAction } from "../actions";

export function ResetPasswordForm({ token }: { token: string }) {
  const { form, onSubmit, formError, isPending } = useActionForm({
    schema: resetPasswordSchema,
    action: resetPasswordAction,
    defaultValues: { token, newPassword: "" },
  });
  const tokenError = form.formState.errors.token?.message;

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6">
      <FormError message={formError ?? tokenError ?? null} />
      <FieldGroup>
        <TextField
          control={form.control}
          name="newPassword"
          label="New password"
          type="password"
          autoComplete="new-password"
          autoFocus
          description={`At least ${PASSWORD_MIN} characters. You will be signed out everywhere.`}
        />
      </FieldGroup>
      <Button type="submit" disabled={isPending}>
        {isPending ? "Saving…" : "Set password"}
      </Button>
    </form>
  );
}
