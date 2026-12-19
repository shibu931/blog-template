import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { announcementKey } from "@/modules/themes/announcement";
import { contrastRatio } from "@/modules/themes/color";
import { fontClass, themeCssVars, themeFrameProps, readableOn } from "@/modules/themes/css";
import { DEFAULT_PRESET, PRESETS, presetConfig } from "@/modules/themes/presets";
import {
  contrastProblems,
  blankSection,
  EMPTY_PALETTE,
  footerLine,
  SOCIAL_NETWORKS,
  socialHref,
  socialLinkProblem,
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
    const current = { ...presetConfig("docs"), site: { name: "My site", description: "Hello" } };
    const applied = presetConfig("tech-blog", current);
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
    const ok = (href: string) => parse((c) => (c.navigation = [{ label: "x", href, children: [] }])).success;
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
    expect(
      parse((c) => (c.navigation = Array.from({ length: 9 }, () => ({ label: "x", href: "/", children: [] })))).success,
    ).toBe(false);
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
    expect(presetConfig("midnight", { ...PRESETS.docs, branding }).branding.logo?.width).toBe(300);
    expect(PRESETS.midnight.branding.logo).toBeNull();
  });
});

describe("theme header and navigation (D2)", () => {
  const valid = presetConfig("tech-blog");
  const parse = (patch: (c: ReturnType<typeof presetConfig>) => void) => {
    const c = structuredClone(valid);
    patch(c);
    return themeConfigSchema.safeParse(c);
  };
  const paths = (r: ReturnType<typeof parse>) => (r.success ? [] : r.error.issues.map((i) => i.path.join(".")));

  it("reads themes saved before D2 with the old header and menu", () => {
    const legacy = structuredClone(valid) as Record<string, unknown> & { header: Record<string, unknown> };
    legacy.header = { variant: "classic", sticky: true, showSearch: true };
    legacy.navigation = [{ label: "All posts", href: "/content" }];
    const parsed = themeConfigSchema.parse(legacy);
    expect(parsed.navigation).toEqual([{ label: "All posts", href: "/content", children: [] }]);
    expect(parsed.header).toMatchObject({ menuAlign: "center", mobileMenu: "inline" });
    expect(parsed.header.cta.enabled).toBe(false);
    expect(parsed.header.announcement).toMatchObject({ enabled: false, dismissible: true });
  });

  it("allows dropdown-only entries, but not empty ones, and checks sub-links like links", () => {
    const sub = [{ label: "Team", href: "/team" }];
    expect(parse((c) => (c.navigation = [{ label: "About", href: "", children: sub }])).success).toBe(true);
    expect(paths(parse((c) => (c.navigation = [{ label: "About", href: "", children: [] }])))).toEqual([
      "navigation.0.href",
    ]);
    const bad = parse(
      (c) =>
        (c.navigation = [{ label: "About", href: "/about", children: [{ label: "x", href: "javascript:alert(1)" }] }]),
    );
    expect(paths(bad)).toEqual(["navigation.0.children.0.href"]);
    const many = Array.from({ length: 9 }, (_, i) => ({ label: `L${i}`, href: `/l${i}` }));
    expect(parse((c) => (c.navigation = [{ label: "More", href: "", children: many }])).success).toBe(false);
  });

  it("requires text and a link for an enabled button, and only then", () => {
    expect(paths(parse((c) => (c.header.cta = { enabled: true, label: "", href: "" })))).toEqual([
      "header.cta.label",
      "header.cta.href",
    ]);
    expect(parse((c) => (c.header.cta = { enabled: false, label: "", href: "" })).success).toBe(true);
    expect(parse((c) => (c.header.cta = { enabled: true, label: "Join", href: "//evil.com" })).success).toBe(false);
    expect(parse((c) => (c.header.cta = { enabled: true, label: "Join", href: "/join" })).success).toBe(true);
  });

  it("validates the announcement, and its key changes with the wording only", () => {
    const a = { enabled: true, text: "", linkLabel: "", href: "", dismissible: true } as const;
    expect(paths(parse((c) => (c.header.announcement = { ...a })))).toEqual(["header.announcement.text"]);
    expect(paths(parse((c) => (c.header.announcement = { ...a, text: "Hi", linkLabel: "More" })))).toEqual([
      "header.announcement.href",
    ]);
    expect(parse((c) => (c.header.announcement = { ...a, text: "x".repeat(161) })).success).toBe(false);
    const one = { ...a, text: "Big news" };
    expect(announcementKey(one)).toBe(announcementKey({ ...one, dismissible: false }));
    expect(announcementKey(one)).not.toBe(announcementKey({ ...one, text: "Bigger news" }));
    expect(announcementKey(one)).not.toBe(announcementKey({ ...one, href: "/news" }));
    expect(announcementKey(one)).toMatch(/^[a-z0-9]+$/);
  });

  it("presets change the look but keep the menu, button, announcement and footer", () => {
    const current = structuredClone(valid);
    current.navigation = [{ label: "About", href: "", children: [{ label: "Team", href: "/team" }] }];
    current.header.cta = { enabled: true, label: "Join", href: "/join" };
    current.header.announcement = { enabled: true, text: "Hi", linkLabel: "", href: "", dismissible: true };
    current.footer = {
      ...current.footer,
      text: "Made with care",
      links: [{ label: "Privacy", href: "/privacy" }],
      social: [{ network: "github", url: "https://github.com/example" }],
    };
    const applied = presetConfig("midnight", current);
    expect(applied.navigation).toEqual(current.navigation);
    expect(applied.header.cta).toEqual(current.header.cta);
    expect(applied.header.announcement).toEqual(current.header.announcement);
    expect(applied.footer).toEqual(current.footer);
    expect(applied.header.variant).toBe(PRESETS.midnight.header.variant);
    expect(applied.header.mobileMenu).toBe(PRESETS.midnight.header.mobileMenu);
    applied.navigation[0]!.children[0]!.label = "Changed";
    expect(current.navigation[0]!.children[0]!.label).toBe("Team");
  });
});

describe("theme footer (D3)", () => {
  const valid = presetConfig("docs");
  const parse = (patch: (c: ReturnType<typeof presetConfig>) => void) => {
    const c = structuredClone(valid);
    patch(c);
    return themeConfigSchema.safeParse(c);
  };
  const paths = (r: ReturnType<typeof parse>) => (r.success ? [] : r.error.issues.map((i) => i.path.join(".")));

  it("reads footers saved before D3 as the simple layout with nothing new", () => {
    const legacy = structuredClone(valid) as unknown as { footer: unknown };
    legacy.footer = { text: "Hi", links: [{ label: "About", href: "/about" }] };
    expect(themeConfigSchema.parse(legacy).footer).toEqual({
      layout: "simple",
      text: "Hi",
      links: [{ label: "About", href: "/about" }],
      about: "",
      showLogo: false,
      columns: [],
      social: [],
    });
  });

  it("limits columns and needs a heading and a link in each", () => {
    const col = { heading: "Read", links: [{ label: "All", href: "/content" }] };
    expect(parse((c) => (c.footer.columns = [col, col, col, col])).success).toBe(true);
    expect(parse((c) => (c.footer.columns = [col, col, col, col, col])).success).toBe(false);
    expect(paths(parse((c) => (c.footer.columns = [{ heading: "", links: [] }])))).toEqual([
      "footer.columns.0.heading",
      "footer.columns.0.links",
    ]);
    expect(
      paths(parse((c) => (c.footer.columns = [{ ...col, links: [{ label: "x", href: "javascript:x" }] }]))),
    ).toEqual(["footer.columns.0.links.0.href"]);
  });

  it("accepts each network's own https addresses only", () => {
    expect(socialLinkProblem("instagram", "https://www.instagram.com/me")).toBeNull();
    expect(socialLinkProblem("x", "https://twitter.com/me")).toBeNull();
    expect(socialLinkProblem("instagram", "https://evil.example/instagram.com")).toMatch(/Instagram address/);
    expect(socialLinkProblem("instagram", "https://instagram.com.evil.example/")).not.toBeNull();
    expect(socialLinkProblem("github", "http://github.com/me")).toMatch(/https/);
    expect(socialLinkProblem("github", "javascript:alert(1)")).not.toBeNull();
    expect(socialLinkProblem("mastodon", "https://mastodon.social/@me")).toBeNull();
    expect(socialLinkProblem("website", "https://example.org")).toBeNull();
    expect(socialLinkProblem("email", "hello@example.com")).toBeNull();
    expect(socialLinkProblem("email", "mailto:hello@example.com")).toBeNull();
    expect(socialLinkProblem("email", "mailto:a@b.c?bcc=x@y.z")).not.toBeNull();
    expect(socialLinkProblem("email", "not an email")).not.toBeNull();
    expect(socialHref("email", "hello@example.com")).toBe("mailto:hello@example.com");
    expect(socialHref("github", "https://github.com/me")).toBe("https://github.com/me");
    for (const n of SOCIAL_NETWORKS) expect(typeof socialLinkProblem(n, "https://")).toBe("string");
    expect(paths(parse((c) => (c.footer.social = [{ network: "youtube", url: "https://vimeo.com/x" }])))).toEqual([
      "footer.social.0.url",
    ]);
  });

  it("fills the year and site name in the bottom line", () => {
    expect(footerLine("", "Herons", 2027)).toBe("© 2027 Herons");
    expect(footerLine("{site} since 2019 – {year}", "Herons", 2027)).toBe("Herons since 2019 – 2027");
    expect(footerLine("Plain text", "Herons", 2027)).toBe("Plain text");
  });
});

describe("homepage sections (D5)", () => {
  const valid = presetConfig("tech-blog");
  const withSections = (...sections: ReturnType<typeof blankSection>[]) => {
    const c = structuredClone(valid);
    c.homepage.sections = sections;
    return themeConfigSchema.safeParse(c);
  };
  const paths = (r: ReturnType<typeof withSections>) => (r.success ? [] : r.error.issues.map((i) => i.path.join(".")));
  const id = "a".repeat(24);

  it("reads sections saved before D5 with every new option at its default", () => {
    const legacy = structuredClone(valid) as unknown as { homepage: { sections: unknown[] } };
    legacy.homepage.sections = [
      { id: "latest", type: "latest", enabled: true, heading: "Latest", limit: 6, categoryId: null },
    ];
    const [s] = themeConfigSchema.parse(legacy).homepage.sections;
    expect(s).toEqual(blankSection("latest", "latest", { heading: "Latest", limit: 6 }));
  });

  it("checks what each section type needs", () => {
    expect(paths(withSections(blankSection("text", "t1")))).toEqual(["homepage.sections.0.text"]);
    expect(withSections(blankSection("text", "t1", { heading: "Hi" })).success).toBe(true);
    expect(
      paths(withSections(blankSection("text", "t1", { heading: "Hi", button: { label: "Go", href: "" } }))),
    ).toEqual(["homepage.sections.0.button.href"]);
    expect(
      withSections(blankSection("text", "t1", { heading: "Hi", button: { label: "Go", href: "javascript:x" } }))
        .success,
    ).toBe(false);
    expect(paths(withSections(blankSection("posts", "p1")))).toEqual(["homepage.sections.0.postIds"]);
    expect(withSections(blankSection("posts", "p1", { postIds: [id] })).success).toBe(true);
    expect(withSections(blankSection("posts", "p1", { postIds: ["nope"] })).success).toBe(false);
    const imageless = blankSection("text", "t1", { heading: "Hi" });
    imageless.style.background = "image";
    expect(paths(withSections(imageless))).toEqual(["homepage.sections.0.style.image"]);
    expect(withSections(blankSection("divider", "d1")).success).toBe(true);
  });

  it("refuses duplicate ids, too many sections and bad columns", () => {
    expect(withSections(blankSection("latest", "x"), blankSection("divider", "x")).success).toBe(false);
    const many = Array.from({ length: 17 }, (_, i) => blankSection("divider", `d${i}`));
    expect(withSections(...many).success).toBe(false);
    const wide = blankSection("latest", "l1");
    wide.style.columns = 5;
    expect(withSections(wide).success).toBe(false);
  });

  it("presets keep the homepage sections", () => {
    const current = structuredClone(valid);
    current.homepage.sections = [blankSection("text", "t1", { heading: "Welcome" })];
    expect(presetConfig("midnight", current).homepage).toEqual(current.homepage);
  });

  it("has CSS for every section background, spacing and card style", () => {
    const css = readFileSync("src/app/globals.css", "utf8");
    for (const b of ["tinted", "accent", "image"]) expect(css).toContain(`.site-section-${b}`);
    for (const sp of ["compact", "roomy"]) expect(css).toContain(`.site-space-${sp}`);
    for (const c of ["flat", "bordered", "raised"]) expect(css).toContain(`[data-section-cards="${c}"]`);
  });
});
