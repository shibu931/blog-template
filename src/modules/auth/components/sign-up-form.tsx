"use client";

import Link from "next/link";
import { FormError } from "@/components/shared/forms/form-error";
import { TextField } from "@/components/shared/forms/text-field";
import { useActionForm } from "@/components/shared/forms/use-action-form";
import { Button } from "@/components/ui/button";
import { FieldGroup } from "@/components/ui/field";
import { PASSWORD_MIN, signUpSchema } from "@/modules/users/shared";
import { signUpAction } from "../actions";

export function SignUpForm({ next }: { next?: string }) {
  const { form, onSubmit, formError, isPending } = useActionForm({
    schema: signUpSchema,
    action: (values) => signUpAction({ ...values, next }),
    defaultValues: { name: "", username: "", email: "", password: "", website: "" },
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6">
      <FormError message={formError} />
      <FieldGroup>
        <TextField control={form.control} name="name" label="Name" autoComplete="name" autoFocus />
        <TextField
          control={form.control}
          name="username"
          label="Username"
          autoComplete="username"
          description="Letters, numbers and underscores. Shown publicly."
        />
        <TextField control={form.control} name="email" label="Email" type="email" autoComplete="email" />
        <TextField
          control={form.control}
          name="password"
          label="Password"
          type="password"
          autoComplete="new-password"
          description={`At least ${PASSWORD_MIN} characters.`}
        />
        {/* Honeypot: invisible to people and assistive technology; bots tend to fill it. */}
        <div aria-hidden className="absolute -left-[10000px] h-px w-px overflow-hidden">
          <label htmlFor="website">Website</label>
          <input id="website" tabIndex={-1} autoComplete="off" {...form.register("website")} />
        </div>
      </FieldGroup>
      <Button type="submit" disabled={isPending}>
        {isPending ? "Creating account…" : "Create account"}
      </Button>
      <p className="text-center text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link
          className="text-foreground underline underline-offset-4"
          href={next ? `/sign-in?next=${encodeURIComponent(next)}` : "/sign-in"}
        >
          Sign in
        </Link>
      </p>
    </form>
  );
}
