"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Controller, useWatch } from "react-hook-form";
import dynamic from "next/dynamic";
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
import type { PostDocument } from "@/editor/document";
import type { EditorMode } from "@/editor/rich-editor";
import { setEditorModeAction } from "@/modules/users/actions";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import type { ActionResult } from "@/server/errors";
import {
  autosavePostAction,
  createPostAction,
  discardAutosaveAction,
  getLatestPostAction,
  updatePostAction,
} from "../actions";
import type { AutosaveDTO } from "../shared";
import { ConflictPanel, type LatestPost } from "./conflict-panel";
import { PostInsights } from "./post-insights";
import {
  CONTENT_WARNING_LABELS,
  CONTENT_WARNINGS,
  postFieldsSchema,
  SOURCE_TYPES,
  VISIBILITY_LABELS,
  POST_VISIBILITIES,
  type ContentWarning,
  type PostFieldsInput,
} from "../schemas";
import { Input } from "@/components/ui/input";
import { FeaturedImageField } from "./featured-image-field";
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

const RichEditor = dynamic(() => import("@/editor/rich-editor").then((m) => m.RichEditor), {
  ssr: false,
  loading: () => (
    <div className="min-h-80 rounded-lg border bg-muted/30" aria-busy="true" aria-label="Loading editor" />
  ),
});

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
  initialMode = "simple",
  canHtmlBlock = false,
  recovery = null,
}: {
  categories: CategoryOption[];
  initial?: PostFieldsInput;
  initialTags?: TagOption[];
  edit?: EditTarget;
  readOnly?: boolean;
  initialMode?: EditorMode;
  canHtmlBlock?: boolean;
  /** The caller's unsaved autosave for this post, if any. */
  recovery?: AutosaveDTO | null;
}) {
  const router = useRouter();
  const version = useRef(edit?.version ?? 0);
  const [mode, setMode] = useState<EditorMode>(initialMode);
  const changeMode = (next: EditorMode) => {
    setMode(next);
    void setEditorModeAction({ mode: next });
  };
  const [tags, setTags] = useState<TagOption[]>(initialTags ?? []);

  const defaults: PostFieldsInput = {
    title: "",
    subtitle: "",
    slug: "",
    excerpt: "",
    doc: { type: "doc", content: [] },
    categoryId: null,
    tagIds: [],
    visibility: "public",
    featuredMediaId: null,
    seo: { title: "", description: "", canonicalUrl: "", focusKeyword: "", noindex: false },
    source: { type: "original", url: "", attribution: "" },
    series: { title: "", part: null },
    contentWarnings: [],
    ...initial,
  };

  const [conflict, setConflict] = useState(false);
  const [latest, setLatest] = useState<LatestPost | null>(null);
  const [recoveryOpen, setRecoveryOpen] = useState(!!recovery);
  const [previewing, setPreviewing] = useState(false);
  const [autosaved, setAutosaved] = useState<string | null>(null);

  const { form, onSubmit, formError, isPending } = useActionForm({
    schema: postFieldsSchema,
    action: async (values): Promise<ActionResult<SaveOutcome>> => {
      if (!edit) return createPostAction(values);
      const result = await updatePostAction({ ...values, id: edit.id, baseVersion: version.current });
      if (!result.ok && result.error.code === "CONFLICT") setConflict(true);
      return result;
    },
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

  // Fetch the newer saved state once a conflict is reported (outside the save transition).
  const editId = edit?.id;
  useEffect(() => {
    if (!conflict || !editId) return;
    let cancelled = false;
    void getLatestPostAction({ id: editId }).then((res) => {
      if (!cancelled && res.ok) setLatest(res.data);
    });
    return () => {
      cancelled = true;
    };
  }, [conflict, editId]);

  const applyLatest = () => {
    if (!latest || !edit) return;
    version.current = latest.version;
    form.reset({
      ...form.getValues(),
      title: latest.title,
      subtitle: latest.subtitle,
      excerpt: latest.excerpt,
      doc: latest.doc,
    });
    setConflict(false);
    setLatest(null);
    void discardAutosaveAction({ id: edit.id });
    router.refresh();
  };

  const overwrite = () => {
    if (!latest) return;
    version.current = latest.version;
    setConflict(false);
    void onSubmit();
  };

  const restoreRecovery = () => {
    if (!recovery) return;
    form.setValue("title", recovery.title, { shouldDirty: true });
    form.setValue("subtitle", recovery.subtitle, { shouldDirty: true });
    form.setValue("excerpt", recovery.excerpt, { shouldDirty: true });
    form.setValue("doc", recovery.doc, { shouldDirty: true });
    setRecoveryOpen(false);
  };

  const discardRecovery = () => {
    setRecoveryOpen(false);
    if (edit) void discardAutosaveAction({ id: edit.id });
  };

  const dirty = form.formState.isDirty;

  // The server state changed (a workflow step, a restored revision, our own save). Follow it,
  // unless there are unsaved edits or a conflict being resolved: those must survive the refresh.
  const serverVersion = edit?.version;
  const syncRef = useRef({ dirty, conflict, defaults, initialTags });
  useEffect(() => {
    syncRef.current = { dirty, conflict, defaults, initialTags };
  });
  useEffect(() => {
    if (serverVersion === undefined) return;
    const { dirty: isDirty, conflict: inConflict, defaults: latestDefaults, initialTags: latestTags } = syncRef.current;
    if (isDirty || inConflict) return;
    version.current = serverVersion;
    form.reset(latestDefaults);
    setTags(latestTags ?? []);
  }, [serverVersion, form]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const watched = useWatch({ control: form.control });
  const lastAutosave = useRef(0);
  const saveRef = useRef<() => void>(() => {});
  useEffect(() => {
    saveRef.current = () => {
      if (!edit || readOnly || !form.formState.isDirty || conflict) return;
      const v = form.getValues();
      lastAutosave.current = Date.now();
      void autosavePostAction({
        id: edit.id,
        baseVersion: version.current,
        title: v.title ?? "",
        subtitle: v.subtitle ?? "",
        excerpt: v.excerpt ?? "",
        doc: v.doc,
      }).then((res) => {
        if (res.ok) setAutosaved(res.data.savedAt);
      });
    };
  });
  // Autosave after 2 s of quiet, and at least every 30 s while typing continues.
  useEffect(() => {
    if (!edit || readOnly || !dirty) return;
    const sinceLast = Date.now() - lastAutosave.current;
    const wait = sinceLast > 30_000 ? 0 : 2_000;
    const t = setTimeout(() => saveRef.current(), wait);
    return () => clearTimeout(t);
  }, [watched, dirty, edit, readOnly]);

  const [wTitle, wExcerpt, wSlug, wDoc, wSeo, wCategory, wTags] = useWatch({
    control: form.control,
    name: ["title", "excerpt", "slug", "doc", "seo", "categoryId", "tagIds"],
  });
  const seoTitle = useWatch({ control: form.control, name: "seo.title" }) ?? "";
  const seoDescription = useWatch({ control: form.control, name: "seo.description" }) ?? "";

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6" aria-label={edit ? "Edit post" : "New post"}>
      <FormError message={formError} />
      {conflict && (
        <ConflictPanel
          mine={{ title: wTitle ?? "", doc: (wDoc as PostDocument | undefined) ?? { type: "doc", content: [] } }}
          latest={latest}
          busy={isPending}
          onReload={applyLatest}
          onOverwrite={overwrite}
        />
      )}
      {recoveryOpen && recovery && !conflict && (
        <Alert data-testid="autosave-recovery">
          <AlertTitle>Unsaved changes found</AlertTitle>
          <AlertDescription className="flex flex-col gap-2">
            <p>
              Your browser or session ended before these changes were saved (autosaved{" "}
              {new Date(recovery.savedAt).toLocaleString("en-US")}).
              {recovery.stale &&
                " The post has been changed since, so restoring will replace those newer changes when you save."}
            </p>
            <div className="flex gap-2">
              <Button type="button" size="sm" onClick={restoreRecovery}>
                Restore them
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={discardRecovery}>
                Discard
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      )}
      <fieldset disabled={readOnly || isPending} className="contents">
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <FieldGroup>
            <TextField control={form.control} name="title" label="Title" maxLength={160} autoComplete="off" />
            <TextField control={form.control} name="subtitle" label="Subtitle" maxLength={200} autoComplete="off" />
            <Controller
              control={form.control}
              name="doc"
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid || undefined}>
                  <FieldLabel htmlFor="field-body">Body</FieldLabel>
                  <RichEditor
                    id="field-body"
                    value={field.value as PostDocument | undefined}
                    onChange={field.onChange}
                    mode={mode}
                    onModeChange={readOnly ? undefined : changeMode}
                    canHtmlBlock={canHtmlBlock}
                    disabled={readOnly || isPending || previewing}
                    invalid={fieldState.invalid}
                    describedBy="field-body-error"
                  />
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
              name="featuredMediaId"
              render={({ field, fieldState }) => (
                <Field>
                  <FieldLabel>Cover image</FieldLabel>
                  <FeaturedImageField value={field.value ?? null} onChange={field.onChange} />
                  <FieldDescription>Shown on cards and at the top of the article.</FieldDescription>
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
              <CardTitle as="h2">Series and warnings</CardTitle>
              <CardDescription>
                For multi-part stories, and advisories shown to readers before the text.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <FieldGroup>
                <TextField control={form.control} name="series.title" label="Series title" maxLength={160} />
                <Controller
                  control={form.control}
                  name="series.part"
                  render={({ field, fieldState }) => (
                    <Field data-invalid={fieldState.invalid || undefined}>
                      <FieldLabel htmlFor="field-series-part">Part number</FieldLabel>
                      <Input
                        id="field-series-part"
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={999}
                        className="w-28"
                        value={field.value ?? ""}
                        onBlur={field.onBlur}
                        onChange={(e) => field.onChange(e.target.value === "" ? null : Number(e.target.value))}
                        aria-invalid={fieldState.invalid || undefined}
                      />
                      {fieldState.error && <FieldError>{fieldState.error.message}</FieldError>}
                    </Field>
                  )}
                />
                <Controller
                  control={form.control}
                  name="contentWarnings"
                  render={({ field }) => {
                    const selected = new Set<ContentWarning>(field.value ?? []);
                    const toggle = (w: ContentWarning, on: boolean) => {
                      const next = new Set(selected);
                      if (on) next.add(w);
                      else next.delete(w);
                      field.onChange(CONTENT_WARNINGS.filter((x) => next.has(x)));
                    };
                    return (
                      <fieldset className="flex flex-col gap-2">
                        <legend className="mb-1 text-sm font-medium">Content warnings</legend>
                        <div className="grid gap-2 sm:grid-cols-2">
                          {CONTENT_WARNINGS.map((w) => (
                            <label key={w} className="flex items-center gap-2 text-sm">
                              <input
                                type="checkbox"
                                className="size-4 accent-primary"
                                checked={selected.has(w)}
                                onChange={(e) => toggle(w, e.target.checked)}
                              />
                              {CONTENT_WARNING_LABELS[w]}
                            </label>
                          ))}
                        </div>
                      </fieldset>
                    );
                  }}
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
        <PostInsights
          input={{
            doc: (wDoc as PostDocument | undefined) ?? { type: "doc", content: [] },
            title: wTitle ?? "",
            excerpt: wExcerpt ?? "",
            slug: wSlug ?? "",
            seo: {
              title: wSeo?.title ?? "",
              description: wSeo?.description ?? "",
              focusKeyword: wSeo?.focusKeyword ?? "",
            },
            hasCategory: !!wCategory,
            tagCount: wTags?.length ?? 0,
          }}
        />
      </fieldset>

      {!readOnly && (
        <div className="sticky bottom-0 z-10 -mx-1 flex items-center gap-3 border-t bg-background/95 px-1 py-3 backdrop-blur">
          <Button type="submit" disabled={isPending || (!!edit && !dirty)}>
            {isPending ? "Saving…" : edit ? "Save changes" : "Create draft"}
          </Button>
          <Button type="button" variant="outline" aria-pressed={previewing} onClick={() => setPreviewing((v) => !v)}>
            {previewing ? "Back to editing" : "Preview"}
          </Button>
          {edit && (
            <span className="text-sm text-muted-foreground" aria-live="polite">
              {dirty
                ? autosaved
                  ? `Unsaved changes · draft kept at ${new Date(autosaved).toLocaleTimeString("en-US")}`
                  : "Unsaved changes"
                : "All changes saved"}
            </span>
          )}
        </div>
      )}
    </form>
  );
}
