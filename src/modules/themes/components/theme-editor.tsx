"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Controller, useFieldArray, useWatch, type Control, type FieldPath } from "react-hook-form";
import { toast } from "sonner";
import { FormError } from "@/components/shared/forms/form-error";
import { TextField } from "@/components/shared/forms/text-field";
import { useActionForm } from "@/components/shared/forms/use-action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { formatDateTime } from "@/lib/format";
import { applyThemePresetAction, publishThemeAction, rollbackThemeAction, saveThemeDraftAction } from "../actions";
import { ColorsEditor, LogoField } from "./branding-fields";
import { AboutField, FooterColumnsEditor, SocialEditor } from "./footer-fields";
import { MenuEditor } from "./menu-fields";
import {
  BUTTON_STYLES,
  CARD_STYLES,
  COLOR_MODES,
  CARD_VARIANTS,
  CONTENT_WIDTHS,
  FONT_FAMILIES,
  FOOTER_LAYOUT_LABELS,
  FOOTER_LAYOUTS,
  FONT_LABELS,
  HEADER_VARIANT_LABELS,
  HEADER_VARIANTS,
  MENU_ALIGNS,
  MOBILE_MENU_LABELS,
  MOBILE_MENUS,
  LOGO_SIZE_PX,
  LOGO_SIZES,
  PRESET_LABELS,
  RADII,
  SECTION_LABELS,
  THEME_PRESETS,
  themeConfigSchema,
  type ThemeAdminState,
  type ThemeConfigInput,
  type ThemePreset,
} from "../shared";

const NONE = "__none";

function SelectField({
  control,
  name,
  label,
  options,
  description,
}: {
  control: Control<ThemeConfigInput>;
  name: FieldPath<ThemeConfigInput>;
  label: string;
  options: readonly { value: string; label: string }[];
  description?: string;
}) {
  const id = `theme-${name}`;
  return (
    <Controller
      control={control}
      name={name}
      render={({ field }) => (
        <Field>
          <FieldLabel htmlFor={id}>{label}</FieldLabel>
          <Select value={String(field.value ?? NONE)} onValueChange={(v) => field.onChange(v === NONE ? null : v)}>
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
          {description && <FieldDescription>{description}</FieldDescription>}
        </Field>
      )}
    />
  );
}

function SwitchField({
  control,
  name,
  label,
}: {
  control: Control<ThemeConfigInput>;
  name: FieldPath<ThemeConfigInput>;
  label: string;
}) {
  const id = `theme-${name}`;
  return (
    <Controller
      control={control}
      name={name}
      render={({ field }) => (
        <Field orientation="horizontal">
          <Switch id={id} checked={!!field.value} onCheckedChange={field.onChange} />
          <FieldContent>
            <FieldLabel htmlFor={id}>{label}</FieldLabel>
          </FieldContent>
        </Field>
      )}
    />
  );
}

const opts = (values: readonly string[], labels?: Record<string, string>) =>
  values.map((v) => ({ value: v, label: labels?.[v] ?? v[0]!.toUpperCase() + v.slice(1) }));

export function ThemeEditor({
  state,
  categories,
  canPublish,
}: {
  state: ThemeAdminState;
  categories: { id: string; label: string }[];
  canPublish: boolean;
}) {
  const router = useRouter();
  const [busy, startBusy] = useTransition();
  const [preset, setPreset] = useState<ThemePreset>(state.draft.preset);
  const { form, onSubmit, formError, isPending } = useActionForm({
    schema: themeConfigSchema,
    action: saveThemeDraftAction,
    defaultValues: state.draft,
    onSuccess: () => {
      toast.success("Draft saved.");
      form.reset(form.getValues());
      router.refresh();
    },
  });
  const [variant, ctaOn, announcementOn] = useWatch({
    control: form.control,
    name: ["header.variant", "header.cta.enabled", "header.announcement.enabled"],
  });
  const footerLayout = useWatch({ control: form.control, name: "footer.layout" });
  const footerLinks = useFieldArray({ control: form.control, name: "footer.links" });
  const sections = useFieldArray({ control: form.control, name: "homepage.sections" });
  const dirty = form.formState.isDirty;

  const run = (fn: () => Promise<{ ok: boolean; error?: { message: string } }>, done: string) =>
    startBusy(async () => {
      const res = await fn();
      if (!res.ok) return void toast.error(res.error?.message ?? "That didn't work.");
      toast.success(done);
      router.refresh();
    });

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6" aria-label="Theme">
        <FormError message={formError} />

        <Card>
          <CardHeader>
            <CardTitle as="h2">Site</CardTitle>
          </CardHeader>
          <CardContent>
            <FieldGroup>
              <TextField control={form.control} name="site.name" label="Site name" maxLength={60} />
              <TextField control={form.control} name="site.description" label="Description" maxLength={200} />
            </FieldGroup>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle as="h2">Logo</CardTitle>
            <CardDescription>
              Upload logos in Media first. Transparent PNG or WebP works best. Applying a preset keeps the logo.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <FieldGroup>
              <LogoField control={form.control} name="branding.logo" label="Logo" />
              <LogoField
                control={form.control}
                name="branding.logoDark"
                label="Logo for dark mode (optional)"
                description="Used instead of the logo when the color mode is Dark, e.g. a light version."
              />
              <SelectField
                control={form.control}
                name="branding.logoSize"
                label="Logo height"
                options={LOGO_SIZES.map((s) => ({ value: s, label: `${s.toUpperCase()} (${LOGO_SIZE_PX[s]}px)` }))}
              />
              <SwitchField control={form.control} name="branding.showName" label="Show the name beside the logo" />
              <SwitchField
                control={form.control}
                name="branding.favicon"
                label="Use the logo as the browser tab icon"
              />
            </FieldGroup>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle as="h2">Look</CardTitle>
            <CardDescription>
              A preset replaces everything below except the site name and description. Unsaved edits are lost.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-6">
            <div className="flex flex-wrap items-end gap-3">
              <Field className="w-60">
                <FieldLabel htmlFor="theme-preset">Preset</FieldLabel>
                <Select value={preset} onValueChange={(v) => setPreset(v as ThemePreset)}>
                  <SelectTrigger id="theme-preset">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {THEME_PRESETS.map((p) => (
                      <SelectItem key={p} value={p}>
                        {PRESET_LABELS[p]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    const res = await applyThemePresetAction({ preset });
                    if (res.ok) form.reset();
                    return res;
                  }, "Preset applied to the draft.")
                }
              >
                Apply preset
              </Button>
            </div>
            <FieldGroup>
              <Controller
                control={form.control}
                name="tokens.primary"
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid || undefined}>
                    <FieldLabel htmlFor="theme-primary">Accent color</FieldLabel>
                    <div className="flex items-center gap-3">
                      <input
                        type="color"
                        aria-label="Pick accent color"
                        value={field.value}
                        onChange={(e) => field.onChange(e.target.value)}
                        className="h-9 w-12 cursor-pointer rounded border bg-transparent p-1"
                      />
                      <input
                        id="theme-primary"
                        value={field.value}
                        onChange={(e) => field.onChange(e.target.value)}
                        spellCheck={false}
                        className="h-9 w-32 rounded-md border bg-background px-3 font-mono text-sm"
                      />
                    </div>
                    {fieldState.error && (
                      <p role="alert" className="text-sm text-destructive">
                        {fieldState.error.message}
                      </p>
                    )}
                  </Field>
                )}
              />
              <SelectField
                control={form.control}
                name="tokens.mode"
                label="Color mode"
                options={opts(COLOR_MODES, { light: "Light", dark: "Dark (moody palette, glow and motion)" })}
              />
              <SelectField control={form.control} name="tokens.radius" label="Corner radius" options={opts(RADII)} />
              <SelectField
                control={form.control}
                name="tokens.contentWidth"
                label="Article width"
                options={opts(CONTENT_WIDTHS)}
              />
              <SelectField
                control={form.control}
                name="tokens.headingFont"
                label="Heading font"
                options={opts(FONT_FAMILIES, FONT_LABELS)}
              />
              <SelectField
                control={form.control}
                name="tokens.bodyFont"
                label="Body font"
                options={opts(FONT_FAMILIES, FONT_LABELS)}
              />
              <SelectField
                control={form.control}
                name="tokens.buttonStyle"
                label="Button shape"
                options={opts(BUTTON_STYLES, { square: "Square", rounded: "Rounded", pill: "Pill" })}
              />
              <SelectField
                control={form.control}
                name="tokens.cardStyle"
                label="Card style"
                options={opts(CARD_STYLES, {
                  flat: "Flat (no outline)",
                  bordered: "Bordered",
                  raised: "Raised (shadow)",
                })}
              />
            </FieldGroup>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle as="h2">Colors</CardTitle>
            <CardDescription>
              Leave a color empty to keep the built-in one. Each color mode has its own set; the site uses the set of
              the color mode chosen above. Text must stay readable: very low contrast can&apos;t be saved.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ColorsEditor control={form.control} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle as="h2">Header and navigation</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <FieldGroup>
              <SelectField
                control={form.control}
                name="header.variant"
                label="Header layout"
                options={opts(HEADER_VARIANTS, HEADER_VARIANT_LABELS)}
              />
              {variant === "classic" && (
                <SelectField
                  control={form.control}
                  name="header.menuAlign"
                  label="Menu position"
                  options={opts(MENU_ALIGNS)}
                />
              )}
              <SelectField
                control={form.control}
                name="header.mobileMenu"
                label="Menu on small screens"
                options={opts(MOBILE_MENUS, MOBILE_MENU_LABELS)}
              />
              <SwitchField
                control={form.control}
                name="header.sticky"
                label="Keep the header visible while scrolling"
              />
              <SwitchField control={form.control} name="header.showSearch" label="Show search" />
            </FieldGroup>
            <MenuEditor control={form.control} />
            <FieldGroup>
              <SwitchField control={form.control} name="header.cta.enabled" label="Show a button in the header" />
              {ctaOn && (
                <div className="grid gap-2 sm:grid-cols-[1fr_1.5fr]">
                  <TextField control={form.control} name="header.cta.label" label="Button text" maxLength={30} />
                  <TextField
                    control={form.control}
                    name="header.cta.href"
                    label="Button link"
                    placeholder="/subscribe or https://…"
                  />
                </div>
              )}
            </FieldGroup>
            <FieldGroup>
              <SwitchField
                control={form.control}
                name="header.announcement.enabled"
                label="Show an announcement above the header"
              />
              {announcementOn && (
                <>
                  <TextField
                    control={form.control}
                    name="header.announcement.text"
                    label="Announcement"
                    maxLength={160}
                  />
                  <div className="grid gap-2 sm:grid-cols-[1fr_1.5fr]">
                    <TextField
                      control={form.control}
                      name="header.announcement.linkLabel"
                      label="Link text (optional)"
                      maxLength={30}
                      placeholder="Learn more"
                    />
                    <TextField
                      control={form.control}
                      name="header.announcement.href"
                      label="Link (optional)"
                      placeholder="/news or https://…"
                    />
                  </div>
                  <SwitchField
                    control={form.control}
                    name="header.announcement.dismissible"
                    label="Readers can close it (it returns when you change the wording)"
                  />
                </>
              )}
            </FieldGroup>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle as="h2">Homepage</CardTitle>
            <CardDescription>Sections appear in this order. Empty sections are skipped.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {sections.fields.map((f, i) => (
              <fieldset key={f.id} className="flex flex-col gap-3 rounded-lg border p-4">
                <legend className="px-1 text-sm font-medium">{SECTION_LABELS[f.type]}</legend>
                <SwitchField control={form.control} name={`homepage.sections.${i}.enabled`} label="Show this section" />
                <TextField
                  control={form.control}
                  name={`homepage.sections.${i}.heading`}
                  label="Heading"
                  maxLength={80}
                />
                <Controller
                  control={form.control}
                  name={`homepage.sections.${i}.limit`}
                  render={({ field }) => (
                    <Field>
                      <FieldLabel htmlFor={`limit-${i}`}>How many</FieldLabel>
                      <input
                        id={`limit-${i}`}
                        type="number"
                        min={1}
                        max={12}
                        value={field.value}
                        onChange={(e) => field.onChange(Number(e.target.value))}
                        className="h-9 w-24 rounded-md border bg-background px-3 text-sm"
                      />
                    </Field>
                  )}
                />
                {f.type === "category-feed" && (
                  <SelectField
                    control={form.control}
                    name={`homepage.sections.${i}.categoryId`}
                    label="Category"
                    options={[
                      { value: NONE, label: "Any category" },
                      ...categories.map((c) => ({ value: c.id, label: c.label })),
                    ]}
                  />
                )}
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={i === 0}
                    onClick={() => sections.move(i, i - 1)}
                  >
                    Move up
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={i === sections.fields.length - 1}
                    onClick={() => sections.move(i, i + 1)}
                  >
                    Move down
                  </Button>
                </div>
              </fieldset>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle as="h2">Lists and articles</CardTitle>
          </CardHeader>
          <CardContent>
            <FieldGroup>
              <SelectField
                control={form.control}
                name="listing.cardVariant"
                label="Post cards"
                options={opts(CARD_VARIANTS)}
              />
              <Controller
                control={form.control}
                name="listing.perPage"
                render={({ field }) => (
                  <Field>
                    <FieldLabel htmlFor="per-page">Posts per page</FieldLabel>
                    <input
                      id="per-page"
                      type="number"
                      min={6}
                      max={24}
                      value={field.value}
                      onChange={(e) => field.onChange(Number(e.target.value))}
                      className="h-9 w-24 rounded-md border bg-background px-3 text-sm"
                    />
                  </Field>
                )}
              />
              <SwitchField control={form.control} name="article.showToc" label="Table of contents" />
              <SwitchField control={form.control} name="article.showProgress" label="Reading progress bar" />
              <SwitchField control={form.control} name="article.showShare" label="Share links" />
              <SwitchField control={form.control} name="article.showRelated" label="Related posts" />
              <SwitchField control={form.control} name="article.showAuthorBox" label="Author box with follow button" />
            </FieldGroup>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle as="h2">Footer</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <SelectField
              control={form.control}
              name="footer.layout"
              label="Footer layout"
              options={opts(FOOTER_LAYOUTS, FOOTER_LAYOUT_LABELS)}
            />
            <SwitchField
              control={form.control}
              name="footer.showLogo"
              label="Show the logo in the footer"
            />
            <AboutField control={form.control} />
            {footerLayout === "columns" && <FooterColumnsEditor control={form.control} />}
            <SocialEditor control={form.control} />
            <TextField
              control={form.control}
              name="footer.text"
              label="Bottom line"
              maxLength={200}
              placeholder="© {year} {site}"
              description="{year} becomes the current year and {site} the site name. Empty: © {year} {site}."
            />
            <LinkRows title="Footer links" rows={footerLinks} control={form.control} base="footer.links" />
          </CardContent>
        </Card>

        <div className="sticky bottom-0 z-10 -mx-1 flex flex-wrap items-center gap-3 border-t bg-background/95 px-1 py-3 backdrop-blur">
          <Button type="submit" disabled={isPending || !dirty}>
            {isPending ? "Saving…" : "Save draft"}
          </Button>
          {canPublish && (
            <Button
              type="button"
              variant="secondary"
              disabled={busy || dirty || (!state.hasUnpublishedChanges && state.version > 0)}
              onClick={() => run(() => publishThemeAction({}), "Theme published.")}
            >
              Publish
            </Button>
          )}
          <Button asChild variant="outline">
            <a href="/api/theme-preview?mode=on" target="_blank" rel="noopener">
              Preview draft
            </a>
          </Button>
          <span className="text-sm text-muted-foreground" aria-live="polite">
            {dirty
              ? "Unsaved changes"
              : state.hasUnpublishedChanges
                ? "Draft differs from the live site"
                : "Draft matches the live site"}
          </span>
        </div>
      </form>

      <aside className="flex flex-col gap-6" aria-label="Versions">
        <Card>
          <CardHeader>
            <CardTitle as="h2">Published versions</CardTitle>
            <CardDescription>
              The live site uses the newest. Restoring publishes an older one again as a new version.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {state.versions.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing published yet. The default look is in use.</p>
            ) : (
              <ul className="flex flex-col divide-y text-sm">
                {state.versions.map((v, i) => (
                  <li key={v.version} className="flex items-center justify-between gap-3 py-2">
                    <span className="flex flex-col">
                      <span className="font-medium">
                        Version {v.version} {i === 0 && <Badge className="ml-1">Live</Badge>}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {formatDateTime(v.publishedAt)}
                        {v.note ? ` · ${v.note}` : ""}
                      </span>
                    </span>
                    {canPublish && i > 0 && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() =>
                          run(() => rollbackThemeAction({ version: v.version }), `Version ${v.version} restored.`)
                        }
                      >
                        Restore
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </aside>
    </div>
  );
}

function LinkRows({
  title,
  rows,
  control,
  base,
}: {
  title: string;
  rows: ReturnType<typeof useFieldArray<ThemeConfigInput, "footer.links">>;
  control: Control<ThemeConfigInput>;
  base: "footer.links";
}) {
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="text-sm font-medium">{title}</legend>
      {rows.fields.map((f, i) => (
        <div key={f.id} className="grid grid-cols-[1fr_1.5fr_auto] items-start gap-2">
          <TextField
            control={control}
            name={`${base}.${i}.label` as FieldPath<ThemeConfigInput>}
            label="Label"
            maxLength={30}
          />
          <TextField
            control={control}
            name={`${base}.${i}.href` as FieldPath<ThemeConfigInput>}
            label="Link"
            placeholder="/about or https://…"
          />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="mt-6"
            onClick={() => rows.remove(i)}
            aria-label={`Remove link ${i + 1}`}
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
          disabled={rows.fields.length >= 8}
          onClick={() => rows.append({ label: "", href: "/" })}
        >
          Add link
        </Button>
      </div>
    </fieldset>
  );
}
