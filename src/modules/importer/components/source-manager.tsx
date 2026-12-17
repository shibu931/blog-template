"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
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
import { Field, FieldContent, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { deleteSourceAction, saveSourceAction } from "../actions";
import type { SourceDTO, SourceValues } from "../shared";

const EMPTY: SourceValues = {
  name: "",
  domain: "",
  allowLive: false,
  contentSelectors: [],
  removeSelectors: [],
  titleSelector: "",
  authorSelector: "",
  dateSelector: "",
  categorySelector: "",
  tagSelector: "",
  rightsHolder: "",
  permissionReference: "",
  permissionScope: "",
  notes: "",
};

const toLines = (v: string[]) => v.join("\n");
const fromLines = (v: string) =>
  v
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

export function SourceDialog({ source, trigger }: { source?: SourceDTO; trigger: React.ReactNode }) {
  const initial: SourceValues = source ? pick(source) : EMPTY;
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<SourceValues>(initial);
  const [content, setContent] = useState(toLines(initial.contentSelectors));
  const [remove, setRemove] = useState(toLines(initial.removeSelectors));
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const base = useId();
  const id = (k: string) => `${base}-${k}`;
  const snapshot = (v: SourceValues, c: string, r: string) =>
    JSON.stringify({ ...v, contentSelectors: fromLines(c), removeSelectors: fromLines(r) });
  const dirty =
    snapshot(values, content, remove) !==
    snapshot(initial, toLines(initial.contentSelectors), toLines(initial.removeSelectors));

  const set =
    <K extends keyof SourceValues>(k: K) =>
    (v: SourceValues[K]) =>
      setValues((s) => ({ ...s, [k]: v }));
  const text = (k: keyof SourceValues, label: string, help?: string, max = 200) => (
    <Field>
      <FieldLabel htmlFor={id(k)}>{label}</FieldLabel>
      <Input id={id(k)} value={values[k] as string} onChange={(e) => set(k)(e.target.value as never)} maxLength={max} />
      {help && <FieldDescription>{help}</FieldDescription>}
    </Field>
  );

  const save = () =>
    start(async () => {
      setError(null);
      const res = await saveSourceAction({
        ...values,
        contentSelectors: fromLines(content),
        removeSelectors: fromLines(remove),
        ...(source ? { id: source.id } : {}),
      });
      if (!res.ok) {
        setError(Object.values(res.error.fieldErrors ?? {})[0]?.[0] ?? res.error.message);
        return void toast.error(res.error.message);
      }
      toast.success(source ? "Source profile saved." : "Source profile added.");
      setOpen(false);
      if (!source) {
        setValues(EMPTY);
        setContent("");
        setRemove("");
      }
      router.refresh();
    });

  const onOpenChange = (next: boolean) => {
    if (!next && dirty && !pending && !window.confirm("Discard your unsaved changes?")) return;
    if (!next && source) {
      setValues(initial);
      setContent(toLines(source.contentSelectors));
      setRemove(toLines(source.removeSelectors));
      setError(null);
    }
    setOpen(next);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{source ? `Edit ${source.name}` : "Add a source profile"}</DialogTitle>
          <DialogDescription>
            How to read one site, and the permission you hold for it. Archived copies of this domain use the same
            profile.
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            {text("name", "Name", undefined, 80)}
            {text("domain", "Domain", "For example storysite.com; subdomains are included.", 253)}
          </div>
          <Field orientation="horizontal">
            <Switch id={id("allowLive")} checked={values.allowLive} onCheckedChange={set("allowLive")} />
            <FieldContent>
              <FieldLabel htmlFor={id("allowLive")}>Allow fetching the live site</FieldLabel>
              <FieldDescription>
                Only if the site still exists and its owner authorized the import. Archive snapshots work without this.
              </FieldDescription>
            </FieldContent>
          </Field>
          <Field>
            <FieldLabel htmlFor={id("content")}>Story content selectors</FieldLabel>
            <Textarea
              id={id("content")}
              rows={2}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder=".storytext"
              className="font-mono text-xs"
            />
            <FieldDescription>
              CSS selectors for the story text, one per line. Leave empty for automatic detection.
            </FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor={id("remove")}>Elements to remove</FieldLabel>
            <Textarea
              id={id("remove")}
              rows={2}
              value={remove}
              onChange={(e) => setRemove(e.target.value)}
              placeholder=".author-note"
              className="font-mono text-xs"
            />
            <FieldDescription>
              Extra selectors for site-specific clutter (ads and navigation are removed anyway).
            </FieldDescription>
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            {text("titleSelector", "Title selector")}
            {text("authorSelector", "Author selector")}
            {text("dateSelector", "Date selector")}
            {text("categorySelector", "Category selector")}
            {text("tagSelector", "Tag selector")}
          </div>
          <fieldset className="grid gap-4 rounded-lg border p-4 sm:grid-cols-2">
            <legend className="px-1 text-sm font-medium">Permission</legend>
            {text("rightsHolder", "Rights holder")}
            {text(
              "permissionReference",
              "Permission reference",
              "Where the permission is recorded (email, contract).",
              500,
            )}
            <div className="sm:col-span-2">
              {text(
                "permissionScope",
                "Permission scope",
                "What may be republished (for example: text of all stories, no images).",
                500,
              )}
            </div>
          </fieldset>
          <Field>
            <FieldLabel htmlFor={id("notes")}>Notes</FieldLabel>
            <Textarea
              id={id("notes")}
              rows={2}
              value={values.notes}
              onChange={(e) => set("notes")(e.target.value)}
              maxLength={2000}
            />
          </Field>
          {error && <FieldError>{error}</FieldError>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function pick(s: SourceDTO): SourceValues {
  const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = s;
  void _id;
  void _c;
  void _u;
  return rest;
}

export function DeleteSourceButton({ source }: { source: SourceDTO }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button size="sm" variant="ghost" disabled={pending}>
          Delete<span className="sr-only"> {source.name}</span>
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete the {source.name} profile?</AlertDialogTitle>
          <AlertDialogDescription>
            Earlier imports keep their records. Live fetching from {source.domain} stops until a profile is added again.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={() =>
              start(async () => {
                const res = await deleteSourceAction({ id: source.id });
                if (!res.ok) return void toast.error(res.error.message);
                toast.success("Source profile deleted.");
                router.refresh();
              })
            }
          >
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
