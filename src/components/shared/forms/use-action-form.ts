"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useState, useTransition } from "react";
import { useForm, type DefaultValues, type FieldValues, type Path } from "react-hook-form";
import type { z } from "zod";
import type { ActionResult } from "@/server/errors";

/**
 * React Hook Form + Zod + a `defineAction` Server Action.
 *
 * - Validates on the client with the same schema the server uses (instant feedback);
 *   the server validates again (it is the authority).
 * - Server field errors are mapped onto form fields; other errors become `formError`.
 * - Actions that `redirect()` navigate away; `isPending` stays true until they do.
 */
export function useActionForm<TIn extends FieldValues, TOut, R>(options: {
  schema: z.ZodType<TOut, TIn>;
  action: (input: TOut) => Promise<ActionResult<R>>;
  defaultValues: DefaultValues<TIn>;
  onSuccess?: (data: R) => void;
  resetOnSuccess?: boolean;
}) {
  const form = useForm<TIn, unknown, TOut>({
    resolver: zodResolver(options.schema),
    defaultValues: options.defaultValues,
    mode: "onTouched",
  });
  const [formError, setFormError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const onSubmit = form.handleSubmit((values) => {
    setFormError(null);
    startTransition(async () => {
      const result = await options.action(values);
      if (result.ok) {
        if (options.resetOnSuccess) form.reset();
        options.onSuccess?.(result.data);
        return;
      }
      const fieldErrors = Object.entries(result.error.fieldErrors ?? {});
      let mapped = false;
      for (const [path, messages] of fieldErrors) {
        if (path !== "_form" && path in form.getValues()) {
          form.setError(path as Path<TIn>, { type: "server", message: messages[0] });
          mapped = true;
        }
      }
      if (!mapped || result.error.code !== "VALIDATION") setFormError(result.error.message);
    });
  });

  return { form, onSubmit, formError, isPending };
}
