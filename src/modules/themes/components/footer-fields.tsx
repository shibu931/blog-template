"use client";

import { Controller, useFieldArray, useWatch, type Control, type FieldPath } from "react-hook-form";
import { TextField } from "@/components/shared/forms/text-field";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  MAX_FOOTER_COLUMNS,
  MAX_SOCIAL_LINKS,
  MAX_SUBMENU_ITEMS,
  SOCIAL_HOSTS,
  SOCIAL_LABELS,
  SOCIAL_NETWORKS,
  type SocialNetwork,
  type ThemeConfigInput,
} from "../shared";

type Path = FieldPath<ThemeConfigInput>;

/** The short "about" text shown with the logo in the footer. */
export function AboutField({ control }: { control: Control<ThemeConfigInput> }) {
  const id = "theme-footer-about";
  return (
    <Controller
      control={control}
      name="footer.about"
      render={({ field, fieldState }) => (
        <Field data-invalid={fieldState.invalid || undefined}>
          <FieldLabel htmlFor={id}>About text</FieldLabel>
          <Textarea
            id={id}
            rows={3}
            maxLength={300}
            name={field.name}
            value={field.value ?? ""}
            onChange={field.onChange}
            onBlur={field.onBlur}
            ref={field.ref}
            aria-invalid={fieldState.invalid || undefined}
          />
          <FieldDescription>
            A sentence or two about the site. Shown in the columns and centered layouts.
          </FieldDescription>
          <FieldError errors={[fieldState.error]} />
        </Field>
      )}
    />
  );
}

/** Up to four link columns, each with a heading. */
export function FooterColumnsEditor({ control }: { control: Control<ThemeConfigInput> }) {
  const columns = useFieldArray({ control, name: "footer.columns" });
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="text-sm font-medium">Link columns</legend>
      {columns.fields.map((f, i) => (
        <div key={f.id} className="flex flex-col gap-3 rounded-lg border p-3">
          <TextField
            control={control}
            name={`footer.columns.${i}.heading` as Path}
            label={`Column ${i + 1} heading`}
            maxLength={40}
          />
          <ColumnLinks control={control} index={i} />
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={i === 0}
              onClick={() => columns.move(i, i - 1)}
              aria-label={`Move column ${i + 1} left`}
            >
              Move left
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={i === columns.fields.length - 1}
              onClick={() => columns.move(i, i + 1)}
              aria-label={`Move column ${i + 1} right`}
            >
              Move right
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="ml-auto"
              onClick={() => columns.remove(i)}
              aria-label={`Remove column ${i + 1}`}
            >
              Remove column
            </Button>
          </div>
        </div>
      ))}
      <div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={columns.fields.length >= MAX_FOOTER_COLUMNS}
          onClick={() => columns.append({ heading: "", links: [{ label: "", href: "/" }] })}
        >
          Add column
        </Button>
      </div>
    </fieldset>
  );
}

function ColumnLinks({ control, index }: { control: Control<ThemeConfigInput>; index: number }) {
  const rows = useFieldArray({ control, name: `footer.columns.${index}.links` as "footer.columns.0.links" });
  return (
    <div className="flex flex-col gap-2 border-l-2 pl-3">
      {rows.fields.map((f, j) => (
        <div key={f.id} className="grid grid-cols-[1fr_1.5fr_auto] items-start gap-2">
          <TextField
            control={control}
            name={`footer.columns.${index}.links.${j}.label` as Path}
            label="Link label"
            maxLength={30}
          />
          <TextField
            control={control}
            name={`footer.columns.${index}.links.${j}.href` as Path}
            label="Link"
            placeholder="/about or https://…"
          />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="mt-6"
            disabled={rows.fields.length <= 1}
            onClick={() => rows.remove(j)}
            aria-label={`Remove link ${j + 1} of column ${index + 1}`}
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
          aria-label={`Add a link to column ${index + 1}`}
        >
          + Link
        </Button>
      </div>
    </div>
  );
}

const placeholder = (network: SocialNetwork) =>
  network === "email"
    ? "hello@example.com"
    : network === "website" || network === "mastodon"
      ? "https://…"
      : `https://${SOCIAL_HOSTS[network]![0]}/…`;

function SocialAddress({ control, index }: { control: Control<ThemeConfigInput>; index: number }) {
  const network = useWatch({ control, name: `footer.social.${index}.network` }) as SocialNetwork;
  return (
    <TextField
      control={control}
      name={`footer.social.${index}.url` as Path}
      label="Address"
      placeholder={placeholder(network)}
    />
  );
}

/** Social profiles, shown as icons in the order given. */
export function SocialEditor({ control }: { control: Control<ThemeConfigInput> }) {
  const rows = useFieldArray({ control, name: "footer.social" });
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="text-sm font-medium">Social links</legend>
      {rows.fields.map((f, i) => (
        <div key={f.id} className="grid grid-cols-[11rem_1fr_auto] items-start gap-2">
          <Controller
            control={control}
            name={`footer.social.${i}.network`}
            render={({ field }) => (
              <Field>
                <FieldLabel htmlFor={`theme-social-${i}`}>Network</FieldLabel>
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger id={`theme-social-${i}`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {SOCIAL_NETWORKS.map((n) => (
                      <SelectItem key={n} value={n}>
                        {SOCIAL_LABELS[n]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            )}
          />
          <SocialAddress control={control} index={i} />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="mt-6"
            onClick={() => rows.remove(i)}
            aria-label={`Remove social link ${i + 1}`}
          >
            Remove
          </Button>
        </div>
      ))}
      <div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={rows.fields.length >= MAX_SOCIAL_LINKS}
          onClick={() => rows.append({ network: "instagram", url: "" })}
        >
          Add social link
        </Button>
      </div>
    </fieldset>
  );
}
