"use client";

import { MoreHorizontal, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Controller } from "react-hook-form";
import { toast } from "sonner";
import { FormError } from "@/components/shared/forms/form-error";
import { TextField } from "@/components/shared/forms/text-field";
import { useActionForm } from "@/components/shared/forms/use-action-form";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { createTagAction, deleteTagAction, updateTagAction } from "../actions";
import { tagFieldsSchema, type TagDTO } from "../schemas";

function TagForm({ tag, onDone }: { tag?: TagDTO; onDone: () => void }) {
  const router = useRouter();
  const { form, onSubmit, formError, isPending } = useActionForm({
    schema: tagFieldsSchema,
    action: (values) => (tag ? updateTagAction({ ...values, id: tag.id }) : createTagAction(values)),
    defaultValues: { name: tag?.name ?? "", slug: tag?.slug ?? "", description: tag?.description ?? "" },
    onSuccess: () => {
      toast.success(tag ? "Tag saved." : "Tag created.");
      onDone();
      router.refresh();
    },
  });
  return (
    <>
      <DialogHeader>
        <DialogTitle>{tag ? `Edit ${tag.name}` : "New tag"}</DialogTitle>
        <DialogDescription>Tag names are unique regardless of capitalization.</DialogDescription>
      </DialogHeader>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <FormError message={formError} />
        <FieldGroup>
          <TextField control={form.control} name="name" label="Name" maxLength={50} autoComplete="off" />
          <TextField
            control={form.control}
            name="slug"
            label="Slug"
            maxLength={80}
            autoComplete="off"
            spellCheck={false}
            description="Leave empty to create it from the name."
          />
          <Controller
            control={form.control}
            name="description"
            render={({ field, fieldState }) => (
              <Field data-invalid={fieldState.invalid || undefined}>
                <FieldLabel htmlFor="field-tag-description">Description</FieldLabel>
                <Textarea {...field} id="field-tag-description" rows={3} maxLength={500} />
                <FieldError errors={[fieldState.error]} />
              </Field>
            )}
          />
        </FieldGroup>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onDone}>
            Cancel
          </Button>
          <Button type="submit" disabled={isPending}>
            {isPending ? "Saving…" : tag ? "Save" : "Create"}
          </Button>
        </DialogFooter>
      </form>
    </>
  );
}

export function NewTagButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Plus aria-hidden />
        New tag
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>{open && <TagForm onDone={() => setOpen(false)} />}</DialogContent>
      </Dialog>
    </>
  );
}

export function TagRowActions({ tag }: { tag: TagDTO }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [isPending, startTransition] = useTransition();

  const remove = () =>
    startTransition(async () => {
      const result = await deleteTagAction({ id: tag.id });
      if (!result.ok) return void toast.error(result.error.message);
      toast.success(`Tag ${tag.name} deleted.`);
      setDeleting(false);
      router.refresh();
    });

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="icon" variant="ghost" aria-label={`Actions for tag ${tag.name}`}>
            <MoreHorizontal aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => setEditing(true)}>Edit</DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onSelect={() => setDeleting(true)}>
            Delete…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={editing} onOpenChange={setEditing}>
        <DialogContent>{editing && <TagForm tag={tag} onDone={() => setEditing(false)} />}</DialogContent>
      </Dialog>
      <AlertDialog open={deleting} onOpenChange={setDeleting}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete tag {tag.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              {tag.postCount > 0
                ? `It is removed from ${tag.postCount} ${tag.postCount === 1 ? "post" : "posts"}. `
                : ""}
              This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={isPending}
              onClick={(e) => {
                e.preventDefault();
                remove();
              }}
            >
              {isPending ? "Deleting…" : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
