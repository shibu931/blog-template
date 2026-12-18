import { luminance } from "./color";
import { LOGO_SIZE_PX, type FontFamily, type ThemeConfig } from "./schemas";

/** Pure helpers: theme tokens to CSS custom properties and class names. */

const RADIUS_REM: Record<ThemeConfig["tokens"]["radius"], string> = {
  none: "0rem",
  sm: "0.25rem",
  md: "0.5rem",
  lg: "0.75rem",
  xl: "1rem",
};

const BUTTON_RADIUS: Record<ThemeConfig["tokens"]["buttonStyle"], string> = {
  square: "0rem",
  rounded: "var(--radius)",
  pill: "9999px",
};

export const CONTENT_WIDTH_REM: Record<ThemeConfig["tokens"]["contentWidth"], string> = {
  narrow: "40rem",
  normal: "46rem",
  wide: "56rem",
};

/** Black or white, whichever reads better on `hex` (WCAG relative luminance). */
export function readableOn(hex: string): "#ffffff" | "#111111" {
  const lum = luminance(hex);
  // Contrast against white is (1.05)/(lum+0.05); against near-black it is (lum+0.05)/0.0575 (approx).
  return 1.05 / (lum + 0.05) >= (lum + 0.05) / 0.0575 ? "#ffffff" : "#111111";
}

/** Custom properties set on the public wrapper element (never on `<html>`, which admin shares). */
export function themeCssVars(config: ThemeConfig): Record<string, string> {
  const { primary, radius, contentWidth, buttonStyle, mode } = config.tokens;
  const vars: Record<string, string> = {
    "--primary": primary,
    "--primary-foreground": readableOn(primary),
    "--ring": primary,
    "--radius": RADIUS_REM[radius],
    "--site-content-width": CONTENT_WIDTH_REM[contentWidth],
    "--site-button-radius": BUTTON_RADIUS[buttonStyle],
    "--site-logo-height": `${LOGO_SIZE_PX[config.branding.logoSize]}px`,
  };
  // Only chosen colours are set; everything else keeps the mode's built-in palette.
  const p = config.colors[mode];
  const set = (name: string, value: string | null) => {
    if (value) vars[name] = value;
  };
  set("--background", p.background);
  if (p.surface ?? p.background) {
    vars["--card"] = (p.surface ?? p.background)!;
    vars["--popover"] = (p.surface ?? p.background)!;
  }
  if (p.text) {
    for (const name of [
      "--foreground",
      "--card-foreground",
      "--popover-foreground",
      "--secondary-foreground",
      "--accent-foreground",
    ])
      vars[name] = p.text;
  }
  set("--muted-foreground", p.muted);
  if (p.border) {
    vars["--border"] = p.border;
    vars["--input"] = p.border;
  }
  set("--site-link", p.link);
  set("--site-accent2", p.accent2);
  set("--site-header-bg", p.headerBg);
  set("--site-header-fg", p.headerText);
  set("--site-footer-bg", p.footerBg);
  set("--site-footer-fg", p.footerText);
  return vars;
}

/** Font class for a curated family (defined in globals.css, backed by next/font variables). */
export const fontClass = (family: FontFamily) => `ff-${family}`;

/** Class names and attributes of the element that carries a theme (public frame and admin preview). */
export function themeFrameProps(config: ThemeConfig): {
  className: string;
  style: Record<string, string>;
  "data-theme-preset": string;
  "data-site-mode": string;
  "data-card-style": string;
} {
  const { mode, bodyFont, cardStyle } = config.tokens;
  return {
    className: `site-frame ${fontClass(bodyFont)} ${mode === "dark" ? "dark" : ""}`,
    style: themeCssVars(config),
    "data-theme-preset": config.preset,
    "data-site-mode": mode,
    "data-card-style": cardStyle,
  };
}
