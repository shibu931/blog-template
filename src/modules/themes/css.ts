import type { ThemeConfig } from "./schemas";

/** Pure helpers: theme tokens to CSS custom properties and class names. */

const RADIUS_REM: Record<ThemeConfig["tokens"]["radius"], string> = {
  none: "0rem",
  sm: "0.25rem",
  md: "0.5rem",
  lg: "0.75rem",
  xl: "1rem",
};

export const CONTENT_WIDTH_REM: Record<ThemeConfig["tokens"]["contentWidth"], string> = {
  narrow: "40rem",
  normal: "46rem",
  wide: "56rem",
};

/** Black or white, whichever reads better on `hex` (WCAG relative luminance). */
export function readableOn(hex: string): "#ffffff" | "#111111" {
  const n = parseInt(hex.slice(1), 16);
  const channel = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const lum = 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
  // Contrast against white is (1.05)/(lum+0.05); against near-black it is (lum+0.05)/0.0575 (approx).
  return 1.05 / (lum + 0.05) >= (lum + 0.05) / 0.0575 ? "#ffffff" : "#111111";
}

/** Custom properties set on the public wrapper element (never on `<html>`, which admin shares). */
export function themeCssVars(config: ThemeConfig): Record<string, string> {
  const { primary, radius, contentWidth } = config.tokens;
  return {
    "--primary": primary,
    "--primary-foreground": readableOn(primary),
    "--ring": primary,
    "--radius": RADIUS_REM[radius],
    "--site-content-width": CONTENT_WIDTH_REM[contentWidth],
  };
}

export const fontClass = (family: "sans" | "serif") => (family === "serif" ? "font-serif" : "font-sans");
