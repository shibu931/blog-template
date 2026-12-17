"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { createDraftAction } from "../actions";
import { MAX_DRAFT_TAGS } from "../shared";

const NONE = "__none__";

export interface DraftDefaults {
  title: string;
  categoryId: string | null;
  /** Shown when the source named a category, so the choice can be checked. */
  sourceCategory: string | null;
  tags: string[];
  attribution: string;
  series: { title: string; part: number | null };
}

const splitTags = (v: string) =>
  v
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);

/** Creates a draft post from an import. The story text is copied as extracted; nothing is published. */
export function CreateDraftDialog({
  importId,
  defaults,
  categories,
}: {
  importId: string;
  defaults: DraftDefaults;
  categories: { id: string; label: string }[];
}) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(defaults.title);
  const [categoryId, setCategoryId] = useState(defaults.categoryId ?? NONE);
  const [tags, setTags] = useState(defaults.tags.join(", "));
  const [attribution, setAttribution] = useState(defaults.attribution);
  const [seriesTitle, setSeriesTitle] = useState(defaults.series.title);
  const [part, setPart] = useState(defaults.series.part === null ? "" : String(defaults.series.part));
  const [errors, setErrors] = useState<Record<string, string[] | undefined>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const base = useId();
  const id = (k: string) => `${base}-${k}`;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      const res = await createDraftAction({
        id: importId,
        title,
        categoryId: categoryId === NONE ? null : categoryId,
        tags: splitTags(tags),
        attribution,
        series: { title: seriesTitle, part: part === "" ? null : Number(part) },
      });
      if (!res.ok) {
        setErrors(res.error.fieldErrors ?? {});
        setMessage(res.error.message);
        return void toast.error(res.error.message);
      }
      const { postId, createdTags, skippedTags } = res.data;
      toast.success(createdTags.length > 0 ? `Draft created. New tags: ${createdTags.join(", ")}.` : "Draft created.");
      if (skippedTags.length > 0) toast.warning(`Tags not added: ${skippedTags.join(", ")}.`);
      setOpen(false);
      router.push(`/admin/posts/${postId}`);
    });
  };

  const tagCount = splitTags(tags).length;
  const err = (k: string) => errors[k]?.[0];

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm">Create draft</Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Create a draft post</DialogTitle>
          <DialogDescription>
            The story text is copied exactly as extracted. The post starts as a draft and is not published.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="flex flex-col gap-5" noValidate>
          <Field data-invalid={!!err("title") || undefined}>
            <FieldLabel htmlFor={id("title")}>Title</FieldLabel>
            <Input
              id={id("title")}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={160}
              required
              aria-invalid={!!err("title") || undefined}
            />
            {err("title") && <FieldError>{err("title")}</FieldError>}
          </Field>
          <Field data-invalid={!!err("categoryId") || undefined}>
            <FieldLabel htmlFor={id("category")}>Category</FieldLabel>
            <Select value={categoryId} onValueChange={setCategoryId}>
              <SelectTrigger id={id("category")}>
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
            {defaults.sourceCategory && (
              <FieldDescription>
                The source filed it under “{defaults.sourceCategory}”.
                {defaults.categoryId ? " The closest category is selected." : " No category here has that name."}
              </FieldDescription>
            )}
            {err("categoryId") && <FieldError>{err("categoryId")}</FieldError>}
          </Field>
          <Field data-invalid={!!err("tags") || undefined}>
            <FieldLabel htmlFor={id("tags")}>Tags</FieldLabel>
            <Input
              id={id("tags")}
              value={tags}
              onChange={(e) => setTags(e.target.value)}
              aria-invalid={!!err("tags") || tagCount > MAX_DRAFT_TAGS || undefined}
            />
            <FieldDescription>
              Separate with commas. Existing tags are reused; new ones are created. {tagCount}/{MAX_DRAFT_TAGS}
            </FieldDescription>
            {err("tags") && <FieldError>{err("tags")}</FieldError>}
          </Field>
          <div className="grid gap-4 sm:grid-cols-[1fr_7rem]">
            <Field data-invalid={!!err("series.title") || undefined}>
              <FieldLabel htmlFor={id("series")}>Series title</FieldLabel>
              <Input
                id={id("series")}
                value={seriesTitle}
                onChange={(e) => setSeriesTitle(e.target.value)}
                maxLength={160}
              />
              {err("series.title") && <FieldError>{err("series.title")}</FieldError>}
            </Field>
            <Field data-invalid={!!err("series.part") || undefined}>
              <FieldLabel htmlFor={id("part")}>Part</FieldLabel>
              <Input
                id={id("part")}
                type="number"
                inputMode="numeric"
                min={1}
                max={999}
                value={part}
                onChange={(e) => setPart(e.target.value)}
                aria-invalid={!!err("series.part") || undefined}
              />
              {err("series.part") && <FieldError>{err("series.part")}</FieldError>}
            </Field>
          </div>
          <Field data-invalid={!!err("attribution") || undefined}>
            <FieldLabel htmlFor={id("attribution")}>Attribution</FieldLabel>
            <Input
              id={id("attribution")}
              value={attribution}
              onChange={(e) => setAttribution(e.target.value)}
              maxLength={200}
              aria-invalid={!!err("attribution") || undefined}
            />
            <FieldDescription>Stored with the post’s source details (type “imported”).</FieldDescription>
            {err("attribution") && <FieldError>{err("attribution")}</FieldError>}
          </Field>
          {message && Object.keys(errors).length === 0 && <FieldError>{message}</FieldError>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? "Creating…" : "Create draft"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
