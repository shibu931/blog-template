"use client";

import { useState } from "react";
import { Controller, useWatch, type Control, type FieldPath } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { mediaUrl } from "@/lib/media-url";
import { MediaLibrary } from "@/modules/media/components/media-library";
import type { MediaDTO } from "@/modules/media/shared";
import {
  COLOR_MODES,
  contrastProblems,
  effectivePalette,
  GOOD_CONTRAST,
  MIN_CONTRAST,
  PALETTE_KEYS,
  PALETTE_LABELS,
  readableOn,
  type PaletteKey,
  type ThemeConfigInput,
  type ThemeLogo,
} from "../shared";

/** Picks a library image (a logo, or a section background); the server re-reads its size on save. */
export function LogoField({
  control,
  name,
  label,
  description,
  emptyText = "No logo",
}: {
  control: Control<ThemeConfigInput>;
  name: "branding.logo" | "branding.logoDark" | `homepage.sections.${number}.style.image`;
  label: string;
  description?: string;
  emptyText?: string;
}) {
  const [picking, setPicking] = useState(false);
  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => {
        const value = field.value as ThemeLogo | null | undefined;
        return (
          <Field data-invalid={fieldState.invalid || undefined}>
            <FieldLabel>{label}</FieldLabel>
            {picking ? (
              <div className="flex flex-col gap-2 rounded-md border p-3">
                <div className="max-h-72 overflow-y-auto">
                  <MediaLibrary
                    mode="pick"
                    onPick={(m: MediaDTO) => {
                      field.onChange({ mediaId: m.id, width: m.width, height: m.height });
                      setPicking(false);
                    }}
                  />
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="self-start"
                  onClick={() => setPicking(false)}
                >
                  Cancel
                </Button>
              </div>
            ) : (
              <div className="flex items-center gap-3">
                {value ? (
                  // Checkerboard behind the logo so transparent areas are visible.
                  <div className="flex h-16 w-40 items-center justify-center rounded-md border bg-[repeating-conic-gradient(#0000000d_0_25%,transparent_0_50%)] bg-[length:12px_12px] p-2">
                    {/* eslint-disable-next-line @next/next/no-img-element -- library variants are already resized */}
                    <img
                      src={mediaUrl(value.mediaId, 480)}
                      alt={label}
                      className="max-h-full max-w-full object-contain"
                    />
                  </div>
                ) : (
                  <div className="flex h-16 w-40 items-center justify-center rounded-md border border-dashed text-xs text-muted-foreground">
                    {emptyText}
                  </div>
                )}
                <div className="flex flex-col gap-1">
                  <Button type="button" size="sm" variant="outline" onClick={() => setPicking(true)}>
                    {value ? "Change" : "Choose image"}
                  </Button>
                  {value && (
                    <Button type="button" size="sm" variant="ghost" onClick={() => field.onChange(null)}>
                      Remove
                    </Button>
                  )}
                </div>
              </div>
            )}
            {description && <FieldDescription>{description}</FieldDescription>}
            {fieldState.error && (
              <p role="alert" className="text-sm text-destructive">
                {fieldState.error.message}
              </p>
            )}
          </Field>
        );
      }}
    />
  );
}

/** One optional colour: empty keeps the built-in colour (shown faded). */
function ColorField({
  control,
  name,
  label,
  fallback,
}: {
  control: Control<ThemeConfigInput>;
  name: FieldPath<ThemeConfigInput>;
  label: string;
  fallback: string;
}) {
  const id = `theme-${name}`;
  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => {
        const value = (field.value as string | null | undefined) ?? null;
        return (
          <Field data-invalid={fieldState.invalid || undefined}>
            <FieldLabel htmlFor={id}>{label}</FieldLabel>
            <div className="flex items-center gap-2">
              <input
                type="color"
                aria-label={`Pick ${label.toLowerCase()}`}
                value={value ?? fallback}
                onChange={(e) => field.onChange(e.target.value)}
                className={`h-9 w-11 cursor-pointer rounded border bg-transparent p-1 ${value ? "" : "opacity-50"}`}
              />
              <input
                id={id}
                value={value ?? ""}
                placeholder={`Default (${fallback})`}
                onChange={(e) => field.onChange(e.target.value.trim() === "" ? null : e.target.value.trim())}
                spellCheck={false}
                className="h-9 w-48 rounded-md border bg-background px-3 font-mono text-sm"
              />
              {value && (
                <Button type="button" size="sm" variant="ghost" onClick={() => field.onChange(null)}>
                  Reset
                </Button>
              )}
            </div>
            {fieldState.error && (
              <p role="alert" className="text-sm text-destructive">
                {fieldState.error.message}
              </p>
            )}
          </Field>
        );
      }}
    />
  );
}

/** Per-mode colour overrides, a live sample and readability warnings. */
export function ColorsEditor({ control }: { control: Control<ThemeConfigInput> }) {
  const activeMode = useWatch({ control, name: "tokens.mode" }) ?? "light";
  const primary = useWatch({ control, name: "tokens.primary" });
  const [mode, setMode] = useState<(typeof COLOR_MODES)[number]>(activeMode);
  const rawPalette = useWatch({ control, name: `colors.${mode}` });
  const palette = Object.fromEntries(PALETTE_KEYS.map((k) => [k, rawPalette?.[k] ?? null])) as Record<
    PaletteKey,
    string | null
  >;
  const validPrimary = /^#[0-9a-fA-F]{6}$/.test(primary ?? "") ? primary! : "#2563eb";
  const eff = effectivePalette(palette, mode, validPrimary);
  const warnings = contrastProblems(palette, mode, validPrimary, GOOD_CONTRAST);
  const fallbacks: Record<PaletteKey, string> = { ...eff, border: mode === "dark" ? "#2a2330" : "#e5e5e5" };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Colors for">
        {COLOR_MODES.map((m) => (
          <Button
            key={m}
            type="button"
            size="sm"
            variant={m === mode ? "default" : "outline"}
            aria-pressed={m === mode}
            onClick={() => setMode(m)}
          >
            {m === "light" ? "Light mode colors" : "Dark mode colors"}
            {m === activeMode ? " (in use)" : ""}
          </Button>
        ))}
      </div>

      {/* Live sample of the chosen colours. */}
      <div className="overflow-hidden rounded-lg border text-sm" aria-label="Color sample" role="img">
        <div
          className="flex items-center justify-between px-4 py-2"
          style={{ background: eff.headerBg, color: eff.headerText }}
        >
          <span className="font-semibold">Site name</span>
          <span>Menu · Links</span>
        </div>
        <div className="flex flex-col gap-3 p-4" style={{ background: eff.background, color: eff.text }}>
          <p>
            Story text reads like this, with{" "}
            <span style={{ color: eff.link, textDecoration: "underline" }}>a link</span> inside it.
          </p>
          <div
            className="rounded-md p-3"
            style={{ background: eff.surface, border: `1px solid ${palette.border ?? fallbacks.border}` }}
          >
            <p className="font-medium">A card</p>
            <p style={{ color: eff.muted }}>Secondary text · 5 min read</p>
          </div>
          <div className="flex gap-2">
            <span
              className="rounded px-2 py-1 text-xs"
              style={{ background: validPrimary, color: readableOn(validPrimary) }}
            >
              Accent
            </span>
            <span
              className="rounded px-2 py-1 text-xs"
              style={{ background: eff.accent2, color: readableOn(eff.accent2) }}
            >
              Secondary accent
            </span>
          </div>
        </div>
        <div className="px-4 py-2" style={{ background: eff.footerBg, color: eff.footerText }}>
          © Footer text
        </div>
      </div>

      {warnings.length > 0 && (
        <ul
          className="flex flex-col gap-1 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm"
          aria-live="polite"
        >
          {warnings.map((w) => (
            <li key={`${w.fg}-${w.bg}`}>
              {w.ratio < MIN_CONTRAST ? "Not allowed: " : "Hard to read: "}
              {PALETTE_LABELS[w.fg]} on {PALETTE_LABELS[w.bg].toLowerCase()} has contrast {w.ratio.toFixed(1)}:1
              {w.ratio < MIN_CONTRAST
                ? ` (at least ${MIN_CONTRAST}:1 needed to save).`
                : ` (${GOOD_CONTRAST}:1 recommended).`}
            </li>
          ))}
        </ul>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        {PALETTE_KEYS.map((k) => (
          <ColorField
            key={`${mode}-${k}`}
            control={control}
            name={`colors.${mode}.${k}` as FieldPath<ThemeConfigInput>}
            label={PALETTE_LABELS[k]}
            fallback={fallbacks[k]}
          />
        ))}
      </div>
    </div>
  );
}
