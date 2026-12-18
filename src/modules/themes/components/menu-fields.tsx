"use client";

import { ArrowDown, ArrowUp } from "lucide-react";
import { useFieldArray, type Control, type FieldPath } from "react-hook-form";
import { TextField } from "@/components/shared/forms/text-field";
import { Button } from "@/components/ui/button";
import { MAX_MENU_ITEMS, MAX_SUBMENU_ITEMS, type ThemeConfigInput } from "../shared";

type Path = FieldPath<ThemeConfigInput>;

/**
 * The header menu: up to eight entries, each a link, a dropdown of sub-links, or a link with a
 * dropdown beside it. Entries can be reordered.
 */
export function MenuEditor({ control }: { control: Control<ThemeConfigInput> }) {
  const items = useFieldArray({ control, name: "navigation" });
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="text-sm font-medium">Menu</legend>
      <p className="text-sm text-muted-foreground">
        Leave an entry&apos;s link empty to make it a dropdown only. Sub-links open from the entry.
      </p>
      {items.fields.map((f, i) => (
        <div key={f.id} className="flex flex-col gap-3 rounded-lg border p-3">
          <div className="grid grid-cols-[1fr_1.5fr] gap-2">
            <TextField control={control} name={`navigation.${i}.label` as Path} label="Label" maxLength={30} />
            <TextField
              control={control}
              name={`navigation.${i}.href` as Path}
              label="Link"
              placeholder="/about or https://…"
            />
          </div>
          <SubLinks control={control} index={i} parent={i + 1} />
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={i === 0}
              onClick={() => items.move(i, i - 1)}
              aria-label={`Move menu entry ${i + 1} up`}
            >
              <ArrowUp aria-hidden /> Up
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={i === items.fields.length - 1}
              onClick={() => items.move(i, i + 1)}
              aria-label={`Move menu entry ${i + 1} down`}
            >
              <ArrowDown aria-hidden /> Down
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="ml-auto"
              onClick={() => items.remove(i)}
              aria-label={`Remove menu entry ${i + 1}`}
            >
              Remove
            </Button>
          </div>
        </div>
      ))}
      <div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={items.fields.length >= MAX_MENU_ITEMS}
          onClick={() => items.append({ label: "", href: "/", children: [] })}
        >
          Add menu entry
        </Button>
      </div>
    </fieldset>
  );
}

function SubLinks({ control, index, parent }: { control: Control<ThemeConfigInput>; index: number; parent: number }) {
  const rows = useFieldArray({ control, name: `navigation.${index}.children` as "navigation.0.children" });
  return (
    <div className="flex flex-col gap-2 border-l-2 pl-3">
      {rows.fields.map((f, j) => (
        <div key={f.id} className="grid grid-cols-[1fr_1.5fr_auto] items-start gap-2">
          <TextField
            control={control}
            name={`navigation.${index}.children.${j}.label` as Path}
            label="Sub-link label"
            maxLength={30}
          />
          <TextField
            control={control}
            name={`navigation.${index}.children.${j}.href` as Path}
            label="Sub-link"
            placeholder="/about or https://…"
          />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="mt-6"
            onClick={() => rows.remove(j)}
            aria-label={`Remove sub-link ${j + 1} of entry ${parent}`}
          >
            Remove
          </Button>
        </div>
      ))}
      <div>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={rows.fields.length >= MAX_SUBMENU_ITEMS}
          onClick={() => rows.append({ label: "", href: "/" })}
          aria-label={`Add a sub-link to entry ${parent}`}
        >
          + Sub-link
        </Button>
      </div>
    </div>
  );
}
