"use client";

import { useEffect, useState } from "react";
import { Controller } from "react-hook-form";
import { FormError } from "@/components/shared/forms/form-error";
import { TextField } from "@/components/shared/forms/text-field";
import { useActionForm } from "@/components/shared/forms/use-action-form";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { sendContactMessageAction } from "../actions";
import { contactMessageSchema } from "../shared";

/** The contact form shown on pages that have it switched on. Works with the inbox in Admin → Messages. */
export function ContactForm({ page }: { page: string }) {
  const [sent, setSent] = useState(false);
  const { form, onSubmit, formError, isPending } = useActionForm({
    schema: contactMessageSchema,
    action: sendContactMessageAction,
    defaultValues: { name: "", email: "", subject: "", message: "", page, website: "" },
    resetOnSuccess: true,
    onSuccess: () => setSent(true),
  });
  // When the form appeared; forms sent within seconds are almost always automated.
  useEffect(() => form.setValue("startedAt", Date.now()), [form]);

  if (sent) {
    return (
      <div role="status" className="site-tile rounded-[var(--radius)] border p-6">
        <p className="font-medium">Thank you, your message was sent.</p>
        <p className="mt-1 text-sm text-muted-foreground">We will reply by email.</p>
        <Button type="button" variant="outline" size="sm" className="mt-4" onClick={() => setSent(false)}>
          Send another message
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate aria-label="Contact" className="flex flex-col gap-5">
      <FormError message={formError} />
      <FieldGroup>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField control={form.control} name="name" label="Your name" autoComplete="name" maxLength={80} />
          <TextField
            control={form.control}
            name="email"
            label="Your email"
            type="email"
            autoComplete="email"
            maxLength={200}
          />
        </div>
        <TextField control={form.control} name="subject" label="Subject (optional)" maxLength={120} />
        <Controller
          control={form.control}
          name="message"
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid || undefined}>
              <FieldLabel htmlFor="contact-message">Message</FieldLabel>
              <Textarea
                id="contact-message"
                rows={7}
                maxLength={5000}
                name={field.name}
                value={field.value ?? ""}
                onChange={field.onChange}
                onBlur={field.onBlur}
                ref={field.ref}
                aria-invalid={fieldState.invalid || undefined}
                aria-describedby={fieldState.error ? "contact-message-error" : undefined}
              />
              <FieldError id="contact-message-error" errors={[fieldState.error]} />
            </Field>
          )}
        />
        {/* Honeypot: invisible to people and assistive technology; bots tend to fill it. */}
        <div aria-hidden className="absolute -left-[10000px] h-px w-px overflow-hidden">
          <label htmlFor="contact-website">Website</label>
          <input id="contact-website" tabIndex={-1} autoComplete="off" {...form.register("website")} />
        </div>
      </FieldGroup>
      <div>
        <Button type="submit" disabled={isPending}>
          {isPending ? "Sending…" : "Send message"}
        </Button>
      </div>
    </form>
  );
}
