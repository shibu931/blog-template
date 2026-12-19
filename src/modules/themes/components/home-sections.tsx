"use client";

import { ArrowDown, ArrowUp, GripVertical } from "lucide-react";
import { useRef, useState } from "react";
import { Controller, useFieldArray, useWatch, type Control, type FieldPath } from "react-hook-form";
import { TextField } from "@/components/shared/forms/text-field";
import { Button } from "@/components/ui/button";
import { Field, FieldContent, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  blankSection,
  DIVIDER_STYLES,
  MAX_HOME_SECTIONS,
  SECTION_ALIGNS,
  SECTION_BACKGROUND_LABELS,
  SECTION_BACKGROUNDS,
  SECTION_CARD_STYLES,
  SECTION_COLUMN_TYPES,
  SECTION_LABELS,
  SECTION_SPACINGS,
  SECTION_TYPES,
  type HomeSection,
  type SectionType,
  type ThemeConfigInput,
} from "../shared";
import { LogoField } from "./branding-fields";

type Path = FieldPath<ThemeConfigInput>;
type Option = { id: string; label: string };
const NONE = "__none";
const cap = (v: string) => v[0]!.toUpperCase() + v.slice(1).replace(/-/g, " ");

/** Types whose number of items is set by "How many". */
const LIMIT_TYPES: readonly SectionType[] = [
  "latest",
  "category-feed",
  "popular-categories",
  "featured-authors",
  "category-grid",
];
/** Types that show cards, so a card style of their own applies. */
const CARD_TYPES: readonly SectionType[] = ["latest", "category-feed", "posts", "category-grid", "featured-authors"];

function newId(type: SectionType, taken: Set<string>): string {
  for (;;) {
    const id = `${type}-${Math.random().toString(36).slice(2, 8)}`.slice(0, 30);
    if (!taken.has(id)) return id;
  }
}

function SelectRow({
  control,
  name,
  label,
  options,
}: {
  control: Control<ThemeConfigInput>;
  name: Path;
  label: string;
  options: readonly { value: string; label: string }[];
}) {
  const id = `theme-${name}`;
  return (
    <Controller
      control={control}
      name={name}
      render={({ field }) => (
        <Field>
          <FieldLabel htmlFor={id}>{label}</FieldLabel>
          <Select
            value={field.value === null || field.value === undefined ? NONE : String(field.value)}
            onValueChange={(v) => field.onChange(v === NONE ? null : /^\d+$/.test(v) ? Number(v) : v)}
          >
            <SelectTrigger id={id}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {options.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      )}
    />
  );
}

/** A filterable checklist; the order of choosing is kept (it is the order on the page). */
function Picker({
  control,
  name,
  label,
  options,
  max,
  description,
}: {
  control: Control<ThemeConfigInput>;
  name: Path;
  label: string;
  options: Option[];
  max: number;
  description: string;
}) {
  const [filter, setFilter] = useState("");
  const id = `theme-${name}`;
  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => {
        const chosen = (field.value as string[] | undefined) ?? [];
        const byId = new Map(options.map((o) => [o.id, o.label]));
        const shown = options.filter((o) => o.label.toLowerCase().includes(filter.trim().toLowerCase())).slice(0, 50);
        const toggle = (optionId: string) =>
          field.onChange(chosen.includes(optionId) ? chosen.filter((x) => x !== optionId) : [...chosen, optionId]);
        return (
          <Field data-invalid={fieldState.invalid || undefined}>
            <FieldLabel htmlFor={id}>{label}</FieldLabel>
            {chosen.length > 0 && (
              <ol className="flex flex-col gap-1 text-sm" aria-label={`${label}: chosen, in order`}>
                {chosen.map((c, i) => (
                  <li key={c} className="flex items-center gap-2">
                    <span className="text-muted-foreground">{i + 1}.</span>
                    <span className="min-w-0 flex-1 truncate">{byId.get(c) ?? "(no longer available)"}</span>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => toggle(c)}
                      aria-label={`Remove ${byId.get(c) ?? "item"}`}
                    >
                      Remove
                    </Button>
                  </li>
                ))}
              </ol>
            )}
            <Input
              id={id}
              type="search"
              placeholder="Filter…"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
            <ul className="max-h-48 overflow-y-auto rounded-md border p-1 text-sm">
              {shown.length === 0 && <li className="p-2 text-muted-foreground">Nothing matches.</li>}
              {shown.map((o) => {
                const checked = chosen.includes(o.id);
                return (
                  <li key={o.id}>
                    <label className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 hover:bg-muted">
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={!checked && chosen.length >= max}
                        onChange={() => toggle(o.id)}
                      />
                      <span className="truncate">{o.label}</span>
                    </label>
                  </li>
                );
              })}
            </ul>
            <FieldDescription>{description}</FieldDescription>
            <FieldError errors={[fieldState.error]} />
          </Field>
        );
      }}
    />
  );
}

function NumberRow({ control, name, label }: { control: Control<ThemeConfigInput>; name: Path; label: string }) {
  const id = `theme-${name}`;
  return (
    <Controller
      control={control}
      name={name}
      render={({ field }) => (
        <Field>
          <FieldLabel htmlFor={id}>{label}</FieldLabel>
          <input
            id={id}
            type="number"
            min={1}
            max={12}
            value={field.value as number}
            onChange={(e) => field.onChange(Number(e.target.value))}
            className="h-9 w-24 rounded-md border bg-background px-3 text-sm"
          />
        </Field>
      )}
    />
  );
}

/** One section's fields; `type` decides which apply. */
function SectionFields({
  control,
  index,
  type,
  categories,
  posts,
}: {
  control: Control<ThemeConfigInput>;
  index: number;
  type: SectionType;
  categories: Option[];
  posts: Option[];
}) {
  const base = `homepage.sections.${index}` as const;
  const background = useWatch({ control, name: `${base}.style.background` });
  const categoryIds = useWatch({ control, name: `${base}.categoryIds` }) ?? [];
  return (
    <div className="flex flex-col gap-4">
      {type !== "divider" && (
        <TextField
          control={control}
          name={`${base}.heading` as Path}
          label={type === "hero" ? "Small label above the title" : "Heading"}
          maxLength={80}
          placeholder={type === "hero" ? "Newest" : undefined}
        />
      )}
      {type === "text" && (
        <>
          <Controller
            control={control}
            name={`${base}.text`}
            render={({ field, fieldState }) => (
              <Field data-invalid={fieldState.invalid || undefined}>
                <FieldLabel htmlFor={`theme-${base}.text`}>Text</FieldLabel>
                <Textarea
                  id={`theme-${base}.text`}
                  rows={4}
                  maxLength={1000}
                  name={field.name}
                  value={field.value ?? ""}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  ref={field.ref}
                  aria-invalid={fieldState.invalid || undefined}
                />
                <FieldDescription>A blank line starts a new paragraph.</FieldDescription>
                <FieldError errors={[fieldState.error]} />
              </Field>
            )}
          />
          <div className="grid gap-2 sm:grid-cols-[1fr_1.5fr]">
            <TextField
              control={control}
              name={`${base}.button.label` as Path}
              label="Button text (optional)"
              maxLength={30}
            />
            <TextField
              control={control}
              name={`${base}.button.href` as Path}
              label="Button link"
              placeholder="/about or https://…"
            />
          </div>
        </>
      )}
      {type === "posts" && (
        <Picker
          control={control}
          name={`${base}.postIds` as Path}
          label="Posts"
          options={posts}
          max={12}
          description="Up to 12 published posts, shown in the order chosen."
        />
      )}
      {type === "category-grid" && (
        <Picker
          control={control}
          name={`${base}.categoryIds` as Path}
          label="Categories"
          options={categories}
          max={12}
          description="Choose up to 12, or none to show the categories with most posts."
        />
      )}
      {type === "category-feed" && (
        <SelectRow
          control={control}
          name={`${base}.categoryId` as Path}
          label="Category"
          options={[
            { value: NONE, label: "Any category" },
            ...categories.map((c) => ({ value: c.id, label: c.label })),
          ]}
        />
      )}
      {type === "divider" && (
        <SelectRow
          control={control}
          name={`${base}.divider` as Path}
          label="Show"
          options={DIVIDER_STYLES.map((d) => ({ value: d, label: d === "line" ? "A line" : "Empty space" }))}
        />
      )}
      {LIMIT_TYPES.includes(type) && !(type === "category-grid" && categoryIds.length > 0) && (
        <NumberRow control={control} name={`${base}.limit` as Path} label="How many" />
      )}

      <details className="rounded-md border p-3">
        <summary className="cursor-pointer text-sm font-medium">Look of this section</summary>
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          {type !== "divider" && (
            <SelectRow
              control={control}
              name={`${base}.style.background` as Path}
              label="Background"
              options={SECTION_BACKGROUNDS.map((b) => ({ value: b, label: SECTION_BACKGROUND_LABELS[b] }))}
            />
          )}
          <SelectRow
            control={control}
            name={`${base}.style.spacing` as Path}
            label="Spacing"
            options={SECTION_SPACINGS.map((v) => ({ value: v, label: cap(v) }))}
          />
          {type !== "divider" && type !== "hero" && (
            <SelectRow
              control={control}
              name={`${base}.style.align` as Path}
              label="Heading and text"
              options={SECTION_ALIGNS.map((v) => ({ value: v, label: v === "left" ? "Left" : "Centered" }))}
            />
          )}
          {CARD_TYPES.includes(type) && (
            <SelectRow
              control={control}
              name={`${base}.style.cardStyle` as Path}
              label="Cards in this section"
              options={SECTION_CARD_STYLES.map((v) => ({ value: v, label: v === "theme" ? "Like the theme" : cap(v) }))}
            />
          )}
          {SECTION_COLUMN_TYPES.includes(type) && (
            <SelectRow
              control={control}
              name={`${base}.style.columns` as Path}
              label="Columns"
              options={[
                { value: NONE, label: "Automatic" },
                ...[1, 2, 3, 4].map((n) => ({ value: String(n), label: String(n) })),
              ]}
            />
          )}
          {background === "image" && (
            <div className="sm:col-span-2">
              <LogoField
                control={control}
                name={`${base}.style.image`}
                label="Background image"
                emptyText="No image"
                description="Shown darkened behind white text."
              />
            </div>
          )}
        </div>
      </details>
    </div>
  );
}

/**
 * The homepage sections: add, remove, switch off, edit and reorder (drag the handle, or use the
 * Up and Down buttons from the keyboard).
 */
export function HomeSectionsEditor({
  control,
  categories,
  posts,
}: {
  control: Control<ThemeConfigInput>;
  categories: Option[];
  posts: Option[];
}) {
  const sections = useFieldArray({ control, name: "homepage.sections" });
  const [adding, setAdding] = useState<SectionType>("text");
  const [dropAt, setDropAt] = useState<number | null>(null);
  const dragFrom = useRef<number | null>(null);
  const rows = useRef<(HTMLFieldSetElement | null)[]>([]);
  const ids = useWatch({ control, name: "homepage.sections" })?.map((s) => s?.id ?? "") ?? [];

  return (
    <div className="flex flex-col gap-4">
      {sections.fields.map((f, i) => (
        <fieldset
          key={f.id}
          ref={(el) => {
            rows.current[i] = el;
          }}
          className={`flex flex-col gap-4 rounded-lg border p-4 ${dropAt === i ? "border-primary ring-2 ring-primary/30" : ""}`}
          onDragOver={(e) => {
            if (dragFrom.current === null) return;
            e.preventDefault();
            setDropAt(i);
          }}
          onDragLeave={() => setDropAt((d) => (d === i ? null : d))}
          onDrop={(e) => {
            e.preventDefault();
            const from = dragFrom.current;
            dragFrom.current = null;
            setDropAt(null);
            if (from !== null && from !== i) sections.move(from, i);
          }}
        >
          <legend className="sr-only">
            Section {i + 1}: {SECTION_LABELS[f.type as SectionType]}
          </legend>
          <div className="flex flex-wrap items-center gap-2">
            <span
              draggable
              role="img"
              aria-label="Drag to reorder"
              title="Drag to reorder"
              className="cursor-grab text-muted-foreground active:cursor-grabbing"
              onDragStart={(e) => {
                dragFrom.current = i;
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", String(i));
                const row = rows.current[i];
                if (row) e.dataTransfer.setDragImage(row, 24, 24);
              }}
              onDragEnd={() => {
                dragFrom.current = null;
                setDropAt(null);
              }}
            >
              <GripVertical className="size-4" aria-hidden />
            </span>
            <span className="text-sm font-medium">{SECTION_LABELS[f.type as SectionType]}</span>
            <Controller
              control={control}
              name={`homepage.sections.${i}.enabled`}
              render={({ field }) => (
                <Field orientation="horizontal" className="ml-auto w-auto">
                  <Switch
                    id={`section-${ids[i] ?? i}-enabled`}
                    checked={!!field.value}
                    onCheckedChange={field.onChange}
                  />
                  <FieldContent>
                    <FieldLabel htmlFor={`section-${ids[i] ?? i}-enabled`}>Show</FieldLabel>
                  </FieldContent>
                </Field>
              )}
            />
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={i === 0}
              onClick={() => sections.move(i, i - 1)}
              aria-label={`Move section ${i + 1} up`}
            >
              <ArrowUp aria-hidden />
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={i === sections.fields.length - 1}
              onClick={() => sections.move(i, i + 1)}
              aria-label={`Move section ${i + 1} down`}
            >
              <ArrowDown aria-hidden />
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => sections.remove(i)}
              aria-label={`Remove section ${i + 1}`}
            >
              Remove
            </Button>
          </div>
          <SectionFields
            control={control}
            index={i}
            type={f.type as SectionType}
            categories={categories}
            posts={posts}
          />
        </fieldset>
      ))}
      <div className="flex flex-wrap items-end gap-2">
        <Field className="w-60">
          <FieldLabel htmlFor="add-section-type">New section</FieldLabel>
          <Select value={adding} onValueChange={(v) => setAdding(v as SectionType)}>
            <SelectTrigger id="add-section-type">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SECTION_TYPES.map((t) => (
                <SelectItem key={t} value={t}>
                  {SECTION_LABELS[t]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Button
          type="button"
          variant="outline"
          disabled={sections.fields.length >= MAX_HOME_SECTIONS}
          onClick={() =>
            sections.append(
              blankSection(adding, newId(adding, new Set(ids)), {
                heading: adding === "text" ? "Welcome" : "",
              }) as HomeSection,
            )
          }
        >
          Add section
        </Button>
      </div>
    </div>
  );
}
