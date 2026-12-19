"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Controller, useWatch, type Control } from "react-hook-form";
import { toast } from "sonner";
import { FormError } from "@/components/shared/forms/form-error";
import { TextField } from "@/components/shared/forms/text-field";
import { useActionForm } from "@/components/shared/forms/use-action-form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldContent, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import type { PostDocument } from "@/editor/document";
import type { EditorMode } from "@/editor/rich-editor";
import { slugify } from "@/lib/slug";
import { savePageAction } from "../actions";
import { PAGE_LAYOUT_LABELS, PAGE_LAYOUTS, savePageSchema, type PageAdminDTO, type SavePageInput } from "../shared";

const RichEditor = dynamic(() => import("@/editor/rich-editor").then((m) => m.RichEditor), {
  ssr: false,
  loading: () => (
    <div className="min-h-80 rounded-lg border bg-muted/30" aria-busy="true" aria-label="Loading editor" />
  ),
});

/**
 * Create/edit form for a page's working copy. Saving never publishes. Edits carry the version
 * the form was loaded at, so a concurrent save by someone else is refused, not overwritten.
 */
export function PageForm({ page, canHtmlBlock }: { page?: PageAdminDTO; canHtmlBlock: boolean }) {
  const router = useRouter();
  const [mode, setMode] = useState<EditorMode>("simple");
  const { form, onSubmit, formError, isPending } = useActionForm({
    schema: savePageSchema,
    action: savePageAction,
    defaultValues: page
      ? {
          id: page.id,
          version: page.version,
          title: page.draft.title,
          slug: page.slug,
          layout: page.draft.layout,
          body: page.draft.body,
          contactForm: page.draft.contactForm,
          seoTitle: page.draft.seoTitle,
          seoDescription: page.draft.seoDescription,
          noindex: page.draft.noindex,
        }
      : {
          title: "",
          slug: "",
          layout: "standard",
          body: { type: "doc", content: [] },
          contactForm: false,
          seoTitle: "",
          seoDescription: "",
          noindex: false,
        },
    onSuccess: (saved) => {
      toast.success("Page saved.");
      if (!page) {
        router.push(`/admin/pages/${saved.id}`);
        return;
      }
      form.reset({ ...form.getValues(), version: saved.version });
      router.refresh();
    },
  });
  const [title, slug] = useWatch({ control: form.control, name: ["title", "slug"] });
  // New pages: the address follows the title until someone changes it by hand.
  const autoSlug = useRef(page ? null : "");
  useEffect(() => {
    if (autoSlug.current === null || form.getValues("slug") !== autoSlug.current) {
      autoSlug.current = null;
      return;
    }
    const next = slugify(title ?? "", 60);
    autoSlug.current = next;
    form.setValue("slug", next, { shouldDirty: true });
  }, [title, form]);
  const dirty = form.formState.isDirty;

  return (
    <form onSubmit={onSubmit} noValidate aria-label="Page" className="flex flex-col gap-6">
      <FormError message={formError} />
      <Card>
        <CardContent className="flex flex-col gap-4 pt-6">
          <FieldGroup>
            <TextField control={form.control} name="title" label="Title" maxLength={120} />
            <TextField
              control={form.control}
              name="slug"
              label="Address"
              maxLength={80}
              description={`The page will be at /${slug || "…"}`}
            />
          </FieldGroup>
          <Controller
            control={form.control}
            name="body"
            render={({ field, fieldState }) => (
              <Field data-invalid={fieldState.invalid || undefined}>
                <FieldLabel htmlFor="page-body">Content</FieldLabel>
                <RichEditor
                  id="page-body"
                  label="Page content"
                  value={field.value as PostDocument | undefined}
                  onChange={field.onChange}
                  mode={mode}
                  onModeChange={setMode}
                  canHtmlBlock={canHtmlBlock}
                  disabled={isPending}
                  invalid={fieldState.invalid}
                  describedBy="page-body-error"
                />
                <FieldError id="page-body-error" errors={[fieldState.error]} />
              </Field>
            )}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle as="h2">Page options</CardTitle>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <Controller
              control={form.control}
              name="layout"
              render={({ field }) => (
                <Field>
                  <FieldLabel htmlFor="page-layout">Layout</FieldLabel>
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger id="page-layout">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PAGE_LAYOUTS.map((l) => (
                        <SelectItem key={l} value={l}>
                          {PAGE_LAYOUT_LABELS[l]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              )}
            />
            <SwitchRow
              control={form.control}
              name="contactForm"
              label="Show a contact form below the content"
              description="Messages arrive in Admin → Messages."
            />
          </FieldGroup>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle as="h2">Search engines</CardTitle>
          <CardDescription>Optional. The title and the start of the page are used when left empty.</CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <TextField control={form.control} name="seoTitle" label="SEO title" maxLength={70} />
            <TextField control={form.control} name="seoDescription" label="SEO description" maxLength={170} />
            <SwitchRow control={form.control} name="noindex" label="Hide this page from search engines" />
          </FieldGroup>
        </CardContent>
      </Card>

      <div className="sticky bottom-0 z-10 -mx-1 flex flex-wrap items-center gap-3 border-t bg-background/95 px-1 py-3 backdrop-blur">
        <Button type="submit" disabled={isPending || (!!page && !dirty)}>
          {isPending ? "Saving…" : page ? "Save draft" : "Create page"}
        </Button>
        <span className="text-sm text-muted-foreground" aria-live="polite">
          {dirty ? "Unsaved changes" : page ? "All changes saved" : ""}
        </span>
      </div>
    </form>
  );
}

function SwitchRow({
  control,
  name,
  label,
  description,
}: {
  control: Control<SavePageInput>;
  name: "contactForm" | "noindex";
  label: string;
  description?: string;
}) {
  const id = `page-${name}`;
  return (
    <Controller
      control={control}
      name={name}
      render={({ field }) => (
        <Field orientation="horizontal">
          <Switch id={id} checked={!!field.value} onCheckedChange={field.onChange} />
          <FieldContent>
            <FieldLabel htmlFor={id}>{label}</FieldLabel>
            {description && <FieldDescription>{description}</FieldDescription>}
          </FieldContent>
        </Field>
      )}
    />
  );
}
