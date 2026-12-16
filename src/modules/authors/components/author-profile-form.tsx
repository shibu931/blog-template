"use client";

import { useState } from "react";
import { Controller } from "react-hook-form";
import { toast } from "sonner";
import { FormError } from "@/components/shared/forms/form-error";
import { TextField } from "@/components/shared/forms/text-field";
import { useActionForm } from "@/components/shared/forms/use-action-form";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { updateAuthorAction, updateOwnAuthorProfileAction } from "../actions";
import { authorProfileSchema, MAX_EXPERTISE, type AuthorProfileDTO } from "../shared";

const SOCIAL_LABELS = {
  website: "Website",
  twitter: "X / Twitter",
  github: "GitHub",
  linkedin: "LinkedIn",
  mastodon: "Mastodon",
} as const;

/**
 * Edits an author profile. `adminFor` makes it the admin variant (any author, by id);
 * without it the form edits the signed-in user's own profile. The server checks which one
 * the caller is allowed to do.
 */
export function AuthorProfileForm({ profile, adminFor }: { profile: AuthorProfileDTO; adminFor?: string }) {
  const [topics, setTopics] = useState(profile.expertise.join(", "));
  const { form, onSubmit, formError, isPending } = useActionForm({
    schema: authorProfileSchema,
    action: (values) =>
      adminFor ? updateAuthorAction({ ...values, id: adminFor }) : updateOwnAuthorProfileAction(values),
    defaultValues: {
      displayName: profile.displayName,
      slug: profile.slug,
      bio: profile.bio,
      expertise: profile.expertise,
      socials: profile.socials,
    },
    onSuccess: () => {
      toast.success("Profile saved.");
      form.reset(form.getValues());
    },
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex max-w-xl flex-col gap-6" aria-label="Author profile">
      <FormError message={formError} />
      <FieldGroup>
        <TextField control={form.control} name="displayName" label="Display name" maxLength={80} autoComplete="off" />
        <TextField
          control={form.control}
          name="slug"
          label="Profile URL name"
          maxLength={80}
          autoComplete="off"
          spellCheck={false}
          description="Lowercase letters, numbers and hyphens. Used in your public author address."
        />
        <Controller
          control={form.control}
          name="bio"
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid || undefined}>
              <FieldLabel htmlFor="field-bio">Bio</FieldLabel>
              <Textarea
                {...field}
                id="field-bio"
                rows={5}
                maxLength={2000}
                aria-invalid={fieldState.invalid || undefined}
              />
              <FieldDescription>{(field.value ?? "").length}/2000</FieldDescription>
              <FieldError errors={[fieldState.error]} />
            </Field>
          )}
        />
        <Controller
          control={form.control}
          name="expertise"
          render={({ fieldState }) => (
            <Field data-invalid={fieldState.invalid || undefined}>
              <FieldLabel htmlFor="field-expertise">Topics you write about</FieldLabel>
              <Input
                id="field-expertise"
                value={topics}
                aria-invalid={fieldState.invalid || undefined}
                onChange={(e) => {
                  setTopics(e.target.value);
                  form.setValue(
                    "expertise",
                    e.target.value
                      .split(",")
                      .map((t) => t.trim())
                      .filter(Boolean),
                    { shouldDirty: true, shouldValidate: true },
                  );
                }}
              />
              <FieldDescription>Separate with commas. Up to {MAX_EXPERTISE}.</FieldDescription>
              <FieldError errors={[fieldState.error]} />
            </Field>
          )}
        />
        {(Object.keys(SOCIAL_LABELS) as (keyof typeof SOCIAL_LABELS)[]).map((key) => (
          <TextField
            key={key}
            control={form.control}
            name={`socials.${key}`}
            label={SOCIAL_LABELS[key]}
            type="url"
            inputMode="url"
            placeholder="https://"
          />
        ))}
      </FieldGroup>
      <div>
        <Button type="submit" disabled={isPending || !form.formState.isDirty}>
          {isPending ? "Saving…" : "Save profile"}
        </Button>
      </div>
    </form>
  );
}
