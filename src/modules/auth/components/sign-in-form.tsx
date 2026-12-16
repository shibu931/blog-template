"use client";

import Link from "next/link";
import { FormError } from "@/components/shared/forms/form-error";
import { TextField } from "@/components/shared/forms/text-field";
import { useActionForm } from "@/components/shared/forms/use-action-form";
import { Button } from "@/components/ui/button";
import { FieldGroup } from "@/components/ui/field";
import { signInSchema } from "@/modules/users/shared";
import { signInAction } from "../actions";

export function SignInForm({ next, registrationOpen }: { next?: string; registrationOpen: boolean }) {
  const { form, onSubmit, formError, isPending } = useActionForm({
    schema: signInSchema,
    action: (values) => signInAction({ ...values, next }),
    defaultValues: { identifier: "", password: "" },
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6">
      <FormError message={formError} />
      <FieldGroup>
        <TextField
          control={form.control}
          name="identifier"
          label="Email or username"
          autoComplete="username"
          autoFocus
        />
        <TextField
          control={form.control}
          name="password"
          label="Password"
          type="password"
          autoComplete="current-password"
        />
      </FieldGroup>
      <Button type="submit" disabled={isPending}>
        {isPending ? "Signing in…" : "Sign in"}
      </Button>
      {registrationOpen ? (
        <p className="text-center text-sm text-muted-foreground">
          No account?{" "}
          <Link
            className="text-foreground underline underline-offset-4"
            href={next ? `/sign-up?next=${encodeURIComponent(next)}` : "/sign-up"}
          >
            Create one
          </Link>
        </p>
      ) : null}
    </form>
  );
}
