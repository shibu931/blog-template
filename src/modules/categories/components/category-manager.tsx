"use client";

import { ArrowDown, ArrowUp, FolderTree, MoreHorizontal, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { Controller } from "react-hook-form";
import { toast } from "sonner";
import { EmptyState } from "@/components/shared/empty-state";
import { FormError } from "@/components/shared/forms/form-error";
import { TextField } from "@/components/shared/forms/text-field";
import { useActionForm } from "@/components/shared/forms/use-action-form";
import { Badge } from "@/components/ui/badge";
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
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  createCategoryAction,
  deleteCategoryAction,
  moveCategoryAction,
  reorderCategoryAction,
  updateCategoryAction,
} from "../actions";
import { categoryFieldsSchema, MAX_CATEGORY_DEPTH, type CategoryNodeDTO } from "../schemas";

const ROOT = "__root";
const NONE = "__none";

type Dialogs =
  | { kind: "create"; parent: CategoryNodeDTO | null }
  | { kind: "edit"; node: CategoryNodeDTO }
  | { kind: "move"; node: CategoryNodeDTO }
  | { kind: "delete"; node: CategoryNodeDTO }
  | null;

function flatten(tree: CategoryNodeDTO[]): CategoryNodeDTO[] {
  return tree.flatMap((n) => [n, ...flatten(n.children)]);
}

function subtreeIds(node: CategoryNodeDTO): Set<string> {
  return new Set(flatten([node]).map((n) => n.id));
}

function height(node: CategoryNodeDTO): number {
  return node.children.reduce((h, c) => Math.max(h, 1 + height(c)), 0);
}

/** Category tree editor. The server re-checks every rule (cycles, depth, slugs). */
export function CategoryManager({ tree }: { tree: CategoryNodeDTO[] }) {
  const [dialog, setDialog] = useState<Dialogs>(null);
  const all = flatten(tree);
  const close = () => setDialog(null);

  return (
    <div className="flex flex-col gap-4">
      <div>
        <Button onClick={() => setDialog({ kind: "create", parent: null })}>
          <Plus aria-hidden />
          New category
        </Button>
      </div>
      {tree.length === 0 ? (
        <EmptyState
          icon={FolderTree}
          title="No categories yet"
          description="Posts can stay uncategorized until you add some."
        />
      ) : (
        <div className="rounded-md border">
          <Tree nodes={tree} onOpen={setDialog} level={1} />
        </div>
      )}
      <Dialog open={!!dialog} onOpenChange={(o) => !o && close()}>
        {dialog && (
          <DialogContent className="max-h-[90vh] overflow-y-auto">
            {dialog.kind === "create" && <CategoryForm parent={dialog.parent} onDone={close} />}
            {dialog.kind === "edit" && <CategoryForm node={dialog.node} onDone={close} />}
            {dialog.kind === "move" && <MoveForm node={dialog.node} all={all} onDone={close} />}
            {dialog.kind === "delete" && <DeleteForm node={dialog.node} all={all} onDone={close} />}
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}

function Tree({ nodes, onOpen, level }: { nodes: CategoryNodeDTO[]; onOpen: (d: Dialogs) => void; level: number }) {
  return (
    <ul className={level > 1 ? "ml-6 border-l" : undefined}>
      {nodes.map((node, i) => (
        <li key={node.id} className="border-b last:border-b-0">
          <Row node={node} first={i === 0} last={i === nodes.length - 1} onOpen={onOpen} />
          {node.children.length > 0 && <Tree nodes={node.children} onOpen={onOpen} level={level + 1} />}
        </li>
      ))}
    </ul>
  );
}

function Row({
  node,
  first,
  last,
  onOpen,
}: {
  node: CategoryNodeDTO;
  first: boolean;
  last: boolean;
  onOpen: (d: Dialogs) => void;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const reorder = (direction: "up" | "down") =>
    startTransition(async () => {
      const result = await reorderCategoryAction({ id: node.id, direction });
      if (!result.ok) return void toast.error(result.error.message);
      router.refresh();
    });

  return (
    <div className="flex items-center gap-3 px-3 py-2">
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{node.name}</span>
          {node.visibility === "hidden" && <Badge variant="outline">Hidden</Badge>}
        </p>
        <p className="truncate text-xs text-muted-foreground">
          /{node.path} · {node.postCount} {node.postCount === 1 ? "post" : "posts"}
        </p>
      </div>
      <div className="flex items-center gap-1">
        <Button
          size="icon"
          variant="ghost"
          disabled={first || isPending}
          onClick={() => reorder("up")}
          aria-label={`Move ${node.name} up`}
        >
          <ArrowUp aria-hidden />
        </Button>
        <Button
          size="icon"
          variant="ghost"
          disabled={last || isPending}
          onClick={() => reorder("down")}
          aria-label={`Move ${node.name} down`}
        >
          <ArrowDown aria-hidden />
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="icon" variant="ghost" aria-label={`More actions for ${node.name}`}>
              <MoreHorizontal aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => onOpen({ kind: "edit", node })}>Edit</DropdownMenuItem>
            <DropdownMenuItem
              disabled={node.depth + 1 >= MAX_CATEGORY_DEPTH}
              onSelect={() => onOpen({ kind: "create", parent: node })}
            >
              Add subcategory
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onOpen({ kind: "move", node })}>Move…</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              disabled={node.children.length > 0}
              onSelect={() => onOpen({ kind: "delete", node })}
            >
              Delete…
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}

function CategoryForm({
  node,
  parent,
  onDone,
}: {
  node?: CategoryNodeDTO;
  parent?: CategoryNodeDTO | null;
  onDone: () => void;
}) {
  const router = useRouter();
  const { form, onSubmit, formError, isPending } = useActionForm({
    schema: categoryFieldsSchema,
    action: (values) =>
      node
        ? updateCategoryAction({ ...values, id: node.id })
        : createCategoryAction({ ...values, parentId: parent?.id ?? null }),
    defaultValues: {
      name: node?.name ?? "",
      slug: node?.slug ?? "",
      description: node?.description ?? "",
      visibility: node?.visibility ?? "public",
      seoTitle: node?.seoTitle ?? "",
      seoDescription: node?.seoDescription ?? "",
    },
    onSuccess: () => {
      toast.success(node ? "Category saved." : "Category created.");
      onDone();
      router.refresh();
    },
  });

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {node ? `Edit ${node.name}` : parent ? `New subcategory of ${parent.name}` : "New category"}
        </DialogTitle>
        <DialogDescription>
          {node
            ? "Renaming or changing the slug updates the paths of its subcategories."
            : "Slugs must be unique among siblings."}
        </DialogDescription>
      </DialogHeader>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <FormError message={formError} />
        <FieldGroup>
          <TextField control={form.control} name="name" label="Name" maxLength={60} autoComplete="off" />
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
                <FieldLabel htmlFor="field-description">Description</FieldLabel>
                <Textarea {...field} id="field-description" rows={3} maxLength={1000} />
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
                    <SelectItem value="public">Public</SelectItem>
                    <SelectItem value="hidden">Hidden from navigation</SelectItem>
                  </SelectContent>
                </Select>
                <FieldDescription>Hidden categories still group posts; they are left out of menus.</FieldDescription>
              </Field>
            )}
          />
          <TextField control={form.control} name="seoTitle" label="SEO title" maxLength={70} />
          <TextField control={form.control} name="seoDescription" label="Meta description" maxLength={160} />
        </FieldGroup>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onDone}>
            Cancel
          </Button>
          <Button type="submit" disabled={isPending}>
            {isPending ? "Saving…" : node ? "Save" : "Create"}
          </Button>
        </DialogFooter>
      </form>
    </>
  );
}

function MoveForm({ node, all, onDone }: { node: CategoryNodeDTO; all: CategoryNodeDTO[]; onDone: () => void }) {
  const router = useRouter();
  const [parentId, setParentId] = useState(node.parentId ?? ROOT);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const id = useId();
  // A category cannot move under itself or its descendants, nor deeper than the limit.
  const excluded = subtreeIds(node);
  const h = height(node);
  const targets = all.filter((c) => !excluded.has(c.id) && c.depth + 1 + h < MAX_CATEGORY_DEPTH);

  const save = () =>
    startTransition(async () => {
      setError(null);
      const result = await moveCategoryAction({ id: node.id, parentId: parentId === ROOT ? null : parentId });
      if (!result.ok) return setError(result.error.message);
      toast.success(`${node.name} moved.`);
      onDone();
      router.refresh();
    });

  return (
    <>
      <DialogHeader>
        <DialogTitle>Move {node.name}</DialogTitle>
        <DialogDescription>Its subcategories move with it.</DialogDescription>
      </DialogHeader>
      <Field data-invalid={!!error || undefined}>
        <FieldLabel htmlFor={id}>New parent</FieldLabel>
        <Select value={parentId} onValueChange={setParentId}>
          <SelectTrigger id={id}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ROOT}>Top level</SelectItem>
            {targets.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.breadcrumb.join(" › ")}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {error && <FieldError>{error}</FieldError>}
      </Field>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button onClick={save} disabled={isPending || parentId === (node.parentId ?? ROOT)}>
          {isPending ? "Moving…" : "Move"}
        </Button>
      </DialogFooter>
    </>
  );
}

function DeleteForm({ node, all, onDone }: { node: CategoryNodeDTO; all: CategoryNodeDTO[]; onDone: () => void }) {
  const router = useRouter();
  const [target, setTarget] = useState(node.parentId ?? NONE);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const id = useId();
  const others = all.filter((c) => c.id !== node.id);

  const remove = () =>
    startTransition(async () => {
      setError(null);
      const result = await deleteCategoryAction({ id: node.id, reassignTo: target === NONE ? null : target });
      if (!result.ok) return setError(result.error.message);
      toast.success(
        result.data.moved > 0 ? `${node.name} deleted. ${result.data.moved} posts moved.` : `${node.name} deleted.`,
      );
      onDone();
      router.refresh();
    });

  return (
    <>
      <DialogHeader>
        <DialogTitle>Delete {node.name}?</DialogTitle>
        <DialogDescription>
          {node.postCount > 0
            ? `Its ${node.postCount} ${node.postCount === 1 ? "post moves" : "posts move"} to the category you choose.`
            : "It has no posts."}{" "}
          This cannot be undone.
        </DialogDescription>
      </DialogHeader>
      <Field data-invalid={!!error || undefined}>
        <FieldLabel htmlFor={id}>Move its posts to</FieldLabel>
        <Select value={target} onValueChange={setTarget}>
          <SelectTrigger id={id}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>Uncategorized</SelectItem>
            {others.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.breadcrumb.join(" › ")}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {error && <FieldError>{error}</FieldError>}
      </Field>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button variant="destructive" onClick={remove} disabled={isPending}>
          {isPending ? "Deleting…" : "Delete"}
        </Button>
      </DialogFooter>
    </>
  );
}
