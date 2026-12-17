import { describe, expect, it } from "vitest";
import { themeCssVars, readableOn } from "@/modules/themes/css";
import { DEFAULT_PRESET, PRESETS, presetConfig } from "@/modules/themes/presets";
import { THEME_PRESETS, themeConfigSchema } from "@/modules/themes/schemas";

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
      ["--primary", "--primary-foreground", "--radius", "--ring", "--site-content-width"].sort(),
    );
    expect(vars["--primary"]).toBe("#dc2626");
  });
});
