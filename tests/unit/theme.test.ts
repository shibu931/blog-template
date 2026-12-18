import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { contrastRatio } from "@/modules/themes/color";
import { fontClass, themeCssVars, themeFrameProps, readableOn } from "@/modules/themes/css";
import { DEFAULT_PRESET, PRESETS, presetConfig } from "@/modules/themes/presets";
import {
  contrastProblems,
  EMPTY_PALETTE,
  FONT_FAMILIES,
  THEME_PRESETS,
  themeConfigSchema,
} from "@/modules/themes/schemas";

describe("theme presets", () => {
  it.each(THEME_PRESETS)("%s is a valid config with unique section ids", (preset) => {
    const config = PRESETS[preset];
    expect(themeConfigSchema.safeParse(config).success).toBe(true);
    expect(config.preset).toBe(preset);
    const ids = config.homepage.sections.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("keeps the site identity when applied, and never shares state between copies", () => {
    const applied = presetConfig("tech-blog", { name: "My site", description: "Hello" });
    expect(applied.site).toEqual({ name: "My site", description: "Hello" });
    applied.header.sticky = !applied.header.sticky;
    expect(PRESETS["tech-blog"].header.sticky).not.toBe(applied.header.sticky);
    expect(presetConfig(DEFAULT_PRESET).preset).toBe(DEFAULT_PRESET);
  });

  it("Midnight is the dark preset; themes saved before color modes read as light", () => {
    expect(PRESETS.midnight.tokens.mode).toBe("dark");
    expect(THEME_PRESETS.filter((p) => PRESETS[p].tokens.mode === "dark")).toEqual(["midnight"]);
    const legacy = structuredClone(PRESETS["tech-blog"]) as { tokens: Record<string, unknown> };
    delete legacy.tokens.mode;
    const parsed = themeConfigSchema.safeParse(legacy);
    expect(parsed.success && parsed.data.tokens.mode).toBe("light");
    expect(
      themeConfigSchema.safeParse({ ...PRESETS.midnight, tokens: { ...PRESETS.midnight.tokens, mode: "dim" } }).success,
    ).toBe(false);
  });

  it("the Midnight accent keeps readable text on buttons", () => {
    expect(readableOn(PRESETS.midnight.tokens.primary)).toBe("#111111");
  });
});

describe("theme validation", () => {
  const valid = presetConfig("minimal-editorial");
  const parse = (patch: (c: ReturnType<typeof presetConfig>) => void) => {
    const c = structuredClone(valid);
    patch(c);
    return themeConfigSchema.safeParse(c);
  };

  it("accepts only hex colors", () => {
    expect(parse((c) => (c.tokens.primary = "#12abEF")).success).toBe(true);
    for (const bad of ["red", "#123", "#12345g", "url(javascript:alert(1))", "#2563eb; background: red"]) {
      expect(parse((c) => (c.tokens.primary = bad)).success).toBe(false);
    }
  });

  it("accepts same-site paths and http(s) links only", () => {
    const ok = (href: string) => parse((c) => (c.navigation = [{ label: "x", href }])).success;
    expect(ok("/about")).toBe(true);
    expect(ok("https://example.com/a")).toBe(true);
    for (const bad of [
      "javascript:alert(1)",
      "//evil.com",
      "data:text/html,x",
      "/\\evil.com",
      "mailto:a@b.c",
      "about",
    ]) {
      expect(ok(bad)).toBe(false);
    }
  });

  it("rejects unknown enum values, oversize lists and stray keys are dropped", () => {
    expect(parse((c) => ((c.header as { variant: string }).variant = "sidebar")).success).toBe(false);
    expect(parse((c) => (c.navigation = Array.from({ length: 9 }, () => ({ label: "x", href: "/" })))).success).toBe(
      false,
    );
    const withExtra = themeConfigSchema.parse({ ...valid, css: "body{display:none}" });
    expect("css" in withExtra).toBe(false);
  });
});

describe("theme css", () => {
  it("picks a readable foreground", () => {
    expect(readableOn("#000000")).toBe("#ffffff");
    expect(readableOn("#ffffff")).toBe("#111111");
    expect(readableOn("#2563eb")).toBe("#ffffff");
    expect(readableOn("#fde047")).toBe("#111111");
  });

  it("emits only known custom properties", () => {
    const vars = themeCssVars(presetConfig("modern-magazine"));
    expect(Object.keys(vars).sort()).toEqual(
      [
        "--primary",
        "--primary-foreground",
        "--radius",
        "--ring",
        "--site-content-width",
        "--site-button-radius",
        "--site-logo-height",
      ].sort(),
    );
    expect(vars["--primary"]).toBe("#dc2626");
  });
});

describe("theme design options (D1)", () => {
  const legacy = () => {
    const old = structuredClone(PRESETS["tech-blog"]) as Record<string, unknown> & { tokens: Record<string, unknown> };
    delete old.branding;
    delete old.colors;
    delete old.tokens.buttonStyle;
    delete old.tokens.cardStyle;
    return old;
  };

  it("reads themes saved before logos, colours and styles with neutral defaults", () => {
    const parsed = themeConfigSchema.parse(legacy());
    expect(parsed.branding).toEqual({ logo: null, logoDark: null, logoSize: "md", showName: true, favicon: true });
    expect(parsed.colors).toEqual({ light: EMPTY_PALETTE, dark: EMPTY_PALETTE });
    expect(parsed.tokens).toMatchObject({ buttonStyle: "rounded", cardStyle: "bordered" });
    // Built-in colours set no variables beyond the original tokens.
    const vars = themeCssVars(parsed);
    expect(
      Object.keys(vars).filter(
        (k) => !k.startsWith("--site-") && !["--primary", "--primary-foreground", "--ring", "--radius"].includes(k),
      ),
    ).toEqual([]);
  });

  it("computes WCAG contrast", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#ffffff", "#ffffff")).toBe(1);
    expect(contrastRatio("#767676", "#ffffff")).toBeCloseTo(4.54, 1);
  });

  it("checks only pairs someone chose, against the mode's built-in colours", () => {
    expect(contrastProblems(EMPTY_PALETTE, "light", "#ffff00")).toEqual([]);
    expect(contrastProblems({ ...EMPTY_PALETTE, text: "#dddddd" }, "light", "#2563eb")).toMatchObject([
      { fg: "text", bg: "background" },
      { fg: "text", bg: "surface" },
    ]);
    // The same light text is fine on the dark palette.
    expect(contrastProblems({ ...EMPTY_PALETTE, text: "#dddddd" }, "dark", "#2563eb")).toEqual([]);
    // Header text defaults to the page text: a dark header background is checked against it.
    expect(contrastProblems({ ...EMPTY_PALETTE, headerBg: "#111111" }, "light", "#2563eb")).toMatchObject([
      { fg: "headerText", bg: "headerBg" },
    ]);
  });

  it("refuses unreadable colours with the field to fix", () => {
    const config = presetConfig("tech-blog");
    config.colors.dark.footerBg = "#f0f0f0";
    const result = themeConfigSchema.safeParse(config);
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(["colors", "dark", "footerBg"]);
    config.colors.dark.footerText = "#111111";
    expect(themeConfigSchema.safeParse(config).success).toBe(true);
  });

  it("applies only the active mode's colours, and the style tokens", () => {
    const config = presetConfig("tech-blog");
    config.colors.light = { ...EMPTY_PALETTE, background: "#fdf6e3", text: "#073642", link: "#b58900" };
    config.colors.dark = { ...EMPTY_PALETTE, background: "#002b36" };
    config.tokens.buttonStyle = "pill";
    const light = themeCssVars(config);
    expect(light).toMatchObject({
      "--background": "#fdf6e3",
      "--card": "#fdf6e3",
      "--foreground": "#073642",
      "--site-link": "#b58900",
      "--site-button-radius": "9999px",
    });
    expect(light).not.toHaveProperty("--site-header-bg");
    config.tokens.mode = "dark";
    expect(themeCssVars(config)["--background"]).toBe("#002b36");
    expect(themeFrameProps(config)).toMatchObject({ "data-site-mode": "dark", "data-card-style": "bordered" });
    expect(themeFrameProps(config).className).toContain("dark");
  });

  it("has a CSS class for every curated font, and presets keep the logo", () => {
    const css = readFileSync("src/app/globals.css", "utf8");
    for (const family of FONT_FAMILIES) expect(css).toContain(`.${fontClass(family)} {`);
    const branding = { ...PRESETS.docs.branding, logo: { mediaId: "a".repeat(24), width: 300, height: 100 } };
    expect(presetConfig("midnight", undefined, branding).branding.logo?.width).toBe(300);
    expect(PRESETS.midnight.branding.logo).toBeNull();
  });
});
