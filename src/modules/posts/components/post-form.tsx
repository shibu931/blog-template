"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Controller, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { FormError } from "@/components/shared/forms/form-error";
import { TextField } from "@/components/shared/forms/text-field";
import { useActionForm } from "@/components/shared/forms/use-action-form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldContent, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import type { ActionResult } from "@/server/errors";
import { createPostAction, updatePostAction } from "../actions";
import {
  MAX_BODY_CHARS,
  postFieldsSchema,
  SOURCE_TYPES,
  VISIBILITY_LABELS,
  POST_VISIBILITIES,
  type PostFieldsInput,
} from "../schemas";
import { TagPicker, type TagOption } from "./tag-picker";

export interface CategoryOption {
  id: string;
  label: string;
  depth: number;
}

const NONE = "__none";
const SOURCE_LABELS: Record<(typeof SOURCE_TYPES)[number], string> = {
  original: "Original",
  syndicated: "Syndicated (published elsewhere first)",
  guest: "Guest contribution",
  imported: "Imported",
};

type EditTarget = { id: string; version: number };
type SaveOutcome = { id: string; version: number } | { version: number; slug: string; revisionCreated: boolean };

/**
 * Create/edit form for a post's working copy. Saving never publishes: the workflow panel
 * does that. Edit saves carry the version the form was loaded at; a concurrent change
 * makes the save fail with a conflict instead of overwriting it.
 */
export function PostForm({
  categories,
  initial,
  initialTags,
  edit,
  readOnly = false,
}: {
  categories: CategoryOption[];
  initial?: PostFieldsInput;
  initialTags?: TagOption[];
  edit?: EditTarget;
  readOnly?: boolean;
}) {
  const router = useRouter();
  const version = useRef(edit?.version ?? 0);
  const [tags, setTags] = useState<TagOption[]>(initialTags ?? []);

  const defaults: PostFieldsInput = {
    title: "",
    subtitle: "",
    slug: "",
    excerpt: "",
    body: "",
    categoryId: null,
    tagIds: [],
    visibility: "public",
    seo: { title: "", description: "", canonicalUrl: "", focusKeyword: "", noindex: false },
    source: { type: "original", url: "", attribution: "" },
    ...initial,
  };

  const { form, onSubmit, formError, isPending } = useActionForm({
    schema: postFieldsSchema,
    action: async (values): Promise<ActionResult<SaveOutcome>> =>
      edit ? updatePostAction({ ...values, id: edit.id, baseVersion: version.current }) : createPostAction(values),
    defaultValues: defaults,
    onSuccess: (data) => {
      if (!edit) {
        toast.success("Draft created.");
        if ("id" in data) router.push(`/admin/posts/${data.id}`);
        return;
      }
      if (!("slug" in data)) return;
      const saved = data;
      version.current = saved.version;
      form.reset({ ...form.getValues(), slug: saved.slug });
      toast.success(saved.revisionCreated ? "Saved. A new revision was recorded." : "Saved.");
      router.refresh();
    },
  });

  const dirty = form.formState.isDirty;
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const body = useWatch({ control: form.control, name: "body" }) ?? "";
  const seoTitle = useWatch({ control: form.control, name: "seo.title" }) ?? "";
  const seoDescription = useWatch({ control: form.control, name: "seo.description" }) ?? "";

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6" aria-label={edit ? "Edit post" : "New post"}>
      <FormError message={formError} />
      <fieldset disabled={readOnly || isPending} className="contents">
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <FieldGroup>
            <TextField control={form.control} name="title" label="Title" maxLength={160} autoComplete="off" />
            <TextField control={form.control} name="subtitle" label="Subtitle" maxLength={200} autoComplete="off" />
            <Controller
              control={form.control}
              name="body"
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid || undefined}>
                  <FieldLabel htmlFor="field-body">Body</FieldLabel>
                  <Textarea
                    {...field}
                    id="field-body"
                    rows={20}
                    className="min-h-80 font-mono text-sm leading-relaxed"
                    aria-invalid={fieldState.invalid || undefined}
                    aria-describedby="field-body-description field-body-error"
                  />
                  <FieldDescription id="field-body-description">
                    Separate paragraphs with a blank line. Start a line with ## , ### or #### for a heading. The rich
                    editor replaces this box in the next release. {body.length.toLocaleString("en-US")} /{" "}
                    {MAX_BODY_CHARS.toLocaleString("en-US")} characters.
                  </FieldDescription>
                  <FieldError id="field-body-error" errors={[fieldState.error]} />
                </Field>
              )}
            />
            <Controller
              control={form.control}
              name="excerpt"
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid || undefined}>
                  <FieldLabel htmlFor="field-excerpt">Excerpt</FieldLabel>
                  <Textarea
                    {...field}
                    id="field-excerpt"
                    rows={3}
                    maxLength={400}
                    aria-invalid={fieldState.invalid || undefined}
                    aria-describedby="field-excerpt-description field-excerpt-error"
                  />
                  <FieldDescription id="field-excerpt-description">
                    Shown in lists and previews. {(field.value ?? "").length}/400
                  </FieldDescription>
                  <FieldError id="field-excerpt-error" errors={[fieldState.error]} />
                </Field>
              )}
            />
          </FieldGroup>

          <FieldGroup>
            <TextField
              control={form.control}
              name="slug"
              label="URL slug"
              maxLength={80}
              autoComplete="off"
              spellCheck={false}
              description={
                edit
                  ? "Changing it after publishing keeps the old URL working (it redirects)."
                  : "Leave empty to create it from the title."
              }
            />
            <Controller
              control={form.control}
              name="categoryId"
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid || undefined}>
                  <FieldLabel htmlFor="field-category">Category</FieldLabel>
                  <Select value={field.value ?? NONE} onValueChange={(v) => field.onChange(v === NONE ? null : v)}>
                    <SelectTrigger id="field-category" aria-invalid={fieldState.invalid || undefined}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>Uncategorized</SelectItem>
                      {categories.map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {c.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FieldError errors={[fieldState.error]} />
                </Field>
              )}
            />
            <Controller
              control={form.control}
              name="tagIds"
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid || undefined}>
                  <FieldLabel htmlFor="field-tags">Tags</FieldLabel>
                  <TagPicker
                    id="field-tags"
                    value={tags}
                    invalid={fieldState.invalid}
                    disabled={readOnly || isPending}
                    onChange={(next) => {
                      setTags(next);
                      field.onChange(next.map((t) => t.id));
                    }}
                  />
                  <FieldError errors={[fieldState.error]} />
                </Field>
              )}
            />
            <Controller
              control={form.control}
              name="visibility"
              render={({ field }) => (
                <Field>
                  <FieldLabel htmlFor="field-visibility">Visibility</FieldLabel>
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger id="field-visibility">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {POST_VISIBILITIES.map((v) => (
                        <SelectItem key={v} value={v}>
                          {VISIBILITY_LABELS[v]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FieldDescription>Unlisted posts are reachable by link but left out of lists.</FieldDescription>
                </Field>
              )}
            />
          </FieldGroup>
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle as="h2">Search engines</CardTitle>
              <CardDescription>Leave empty to use the title and excerpt.</CardDescription>
            </CardHeader>
            <CardContent>
              <FieldGroup>
                <TextField
                  control={form.control}
                  name="seo.title"
                  label="SEO title"
                  maxLength={70}
                  description={`${seoTitle.length}/70`}
                />
                <TextField
                  control={form.control}
                  name="seo.description"
                  label="Meta description"
                  maxLength={160}
                  description={`${seoDescription.length}/160`}
                />
                <TextField control={form.control} name="seo.focusKeyword" label="Focus keyword" maxLength={60} />
                <TextField
                  control={form.control}
                  name="seo.canonicalUrl"
                  label="Canonical URL"
                  type="url"
                  inputMode="url"
                  description="Only when the original lives elsewhere."
                />
                <Controller
                  control={form.control}
                  name="seo.noindex"
                  render={({ field }) => (
                    <Field orientation="horizontal">
                      <Switch id="field-noindex" checked={!!field.value} onCheckedChange={field.onChange} />
                      <FieldContent>
                        <FieldLabel htmlFor="field-noindex">Hide from search engines</FieldLabel>
                        <FieldDescription>Adds a noindex directive to the page.</FieldDescription>
                      </FieldContent>
                    </Field>
                  )}
                />
              </FieldGroup>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle as="h2">Source</CardTitle>
              <CardDescription>Where this content comes from.</CardDescription>
            </CardHeader>
            <CardContent>
              <FieldGroup>
                <Controller
                  control={form.control}
                  name="source.type"
                  render={({ field }) => (
                    <Field>
                      <FieldLabel htmlFor="field-source-type">Type</FieldLabel>
                      <Select value={field.value} onValueChange={field.onChange}>
                        <SelectTrigger id="field-source-type">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {SOURCE_TYPES.map((t) => (
                            <SelectItem key={t} value={t}>
                              {SOURCE_LABELS[t]}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </Field>
                  )}
                />
                <TextField control={form.control} name="source.url" label="Source URL" type="url" inputMode="url" />
                <TextField control={form.control} name="source.attribution" label="Attribution" maxLength={200} />
              </FieldGroup>
            </CardContent>
          </Card>
        </div>
      </fieldset>

      {!readOnly && (
        <div className="sticky bottom-0 z-10 -mx-1 flex items-center gap-3 border-t bg-background/95 px-1 py-3 backdrop-blur">
          <Button type="submit" disabled={isPending || (!!edit && !dirty)}>
            {isPending ? "Saving…" : edit ? "Save changes" : "Create draft"}
          </Button>
          {edit && (
            <span className="text-sm text-muted-foreground" aria-live="polite">
              {dirty ? "Unsaved changes" : "All changes saved"}
            </span>
          )}
        </div>
      )}
    </form>
  );
}
