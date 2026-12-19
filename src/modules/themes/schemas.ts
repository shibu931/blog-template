import { z } from "zod";
import { contrastRatio, MIN_CONTRAST } from "./color";

/**
 * The site theme: validated JSON rendered by fixed components (ARCHITECTURE.md §9.1).
 * There is no free-form CSS, HTML or script anywhere in it: colors are hex, everything
 * else is an enum or a bounded string, and links are same-site paths or http(s) URLs.
 */

export const THEME_PRESETS = [
  "minimal-editorial",
  "modern-magazine",
  "tech-blog",
  "personal",
  "news-portal",
  "docs",
  "midnight",
] as const;
export type ThemePreset = (typeof THEME_PRESETS)[number];

export const PRESET_LABELS: Record<ThemePreset, string> = {
  "minimal-editorial": "Minimal editorial",
  "modern-magazine": "Modern magazine",
  "tech-blog": "Tech blog",
  personal: "Personal",
  "news-portal": "News portal",
  docs: "Docs",
  midnight: "Midnight (dark)",
};

/**
 * Curated fonts (self-hosted by next/font, downloaded by the browser only when a theme uses
 * them). `sans` and `serif` are the original two, kept so stored themes stay valid.
 */
export const FONT_FAMILIES = [
  "sans",
  "inter",
  "dm-sans",
  "space-grotesk",
  "serif",
  "lora",
  "merriweather",
  "playfair",
] as const;
export type FontFamily = (typeof FONT_FAMILIES)[number];
export const FONT_LABELS: Record<FontFamily, string> = {
  sans: "Geist (sans)",
  inter: "Inter (sans)",
  "dm-sans": "DM Sans (sans)",
  "space-grotesk": "Space Grotesk (sans)",
  serif: "Source Serif (serif)",
  lora: "Lora (serif)",
  merriweather: "Merriweather (serif)",
  playfair: "Playfair Display (serif)",
};
export const BUTTON_STYLES = ["square", "rounded", "pill"] as const;
export const CARD_STYLES = ["flat", "bordered", "raised"] as const;
export const LOGO_SIZES = ["sm", "md", "lg", "xl"] as const;
export const LOGO_SIZE_PX: Record<(typeof LOGO_SIZES)[number], number> = { sm: 24, md: 32, lg: 40, xl: 56 };
export const RADII = ["none", "sm", "md", "lg", "xl"] as const;
export const CONTENT_WIDTHS = ["narrow", "normal", "wide"] as const;
export const COLOR_MODES = ["light", "dark"] as const;
export const HEADER_VARIANTS = ["classic", "centered", "minimal"] as const;
export const HEADER_VARIANT_LABELS: Record<(typeof HEADER_VARIANTS)[number], string> = {
  classic: "Logo left, menu beside it",
  centered: "Logo centered, menu below",
  minimal: "Compact",
};
export const MENU_ALIGNS = ["left", "center", "right"] as const;
/** How the menu behaves on small screens. `inline` (links wrap under the logo) is what themes did before. */
export const MOBILE_MENUS = ["inline", "dropdown", "drawer"] as const;
export const MOBILE_MENU_LABELS: Record<(typeof MOBILE_MENUS)[number], string> = {
  inline: "Links wrap under the logo",
  dropdown: "Menu button, list below the header",
  drawer: "Menu button, panel from the side",
};
export const FOOTER_LAYOUTS = ["simple", "columns", "centered"] as const;
export const FOOTER_LAYOUT_LABELS: Record<(typeof FOOTER_LAYOUTS)[number], string> = {
  simple: "Simple (links and a line of text)",
  columns: "Columns (about block and link columns)",
  centered: "Centered",
};
export const MAX_FOOTER_COLUMNS = 4;
export const MAX_SOCIAL_LINKS = 12;

/** Social profiles shown as icons. Each brand only accepts its own web addresses. */
export const SOCIAL_NETWORKS = [
  "x",
  "facebook",
  "instagram",
  "linkedin",
  "youtube",
  "tiktok",
  "threads",
  "bluesky",
  "mastodon",
  "pinterest",
  "reddit",
  "discord",
  "telegram",
  "whatsapp",
  "twitch",
  "github",
  "patreon",
  "substack",
  "medium",
  "email",
  "website",
] as const;
export type SocialNetwork = (typeof SOCIAL_NETWORKS)[number];
export const SOCIAL_LABELS: Record<SocialNetwork, string> = {
  x: "X (Twitter)",
  facebook: "Facebook",
  instagram: "Instagram",
  linkedin: "LinkedIn",
  youtube: "YouTube",
  tiktok: "TikTok",
  threads: "Threads",
  bluesky: "Bluesky",
  mastodon: "Mastodon",
  pinterest: "Pinterest",
  reddit: "Reddit",
  discord: "Discord",
  telegram: "Telegram",
  whatsapp: "WhatsApp",
  twitch: "Twitch",
  github: "GitHub",
  patreon: "Patreon",
  substack: "Substack",
  medium: "Medium",
  email: "Email",
  website: "Website",
};
/** Hosts each network's links must be on (or a subdomain of). Mastodon and websites can be anywhere. */
export const SOCIAL_HOSTS: Partial<Record<SocialNetwork, readonly string[]>> = {
  x: ["x.com", "twitter.com"],
  facebook: ["facebook.com", "fb.com"],
  instagram: ["instagram.com"],
  linkedin: ["linkedin.com"],
  youtube: ["youtube.com", "youtu.be"],
  tiktok: ["tiktok.com"],
  threads: ["threads.net", "threads.com"],
  bluesky: ["bsky.app"],
  pinterest: ["pinterest.com"],
  reddit: ["reddit.com"],
  discord: ["discord.gg", "discord.com"],
  telegram: ["t.me", "telegram.me"],
  whatsapp: ["wa.me", "whatsapp.com"],
  twitch: ["twitch.tv"],
  github: ["github.com"],
  patreon: ["patreon.com"],
  substack: ["substack.com"],
  medium: ["medium.com"],
};

/** Why a social link is refused, or null when it is fine. */
export function socialLinkProblem(network: SocialNetwork, url: string): string | null {
  if (network === "email") {
    const address = url.replace(/^mailto:/i, "");
    return /^[^\s@/:?#]+@[^\s@/:?#]+\.[^\s@/:?#]+$/.test(address) ? null : "Enter an email address.";
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return "Enter a full address starting with https://.";
  }
  if (parsed.protocol !== "https:") return "Enter a full address starting with https://.";
  const hosts = SOCIAL_HOSTS[network];
  const host = parsed.hostname.toLowerCase();
  if (hosts && !hosts.some((h) => host === h || host.endsWith(`.${h}`)))
    return `Use a ${SOCIAL_LABELS[network]} address (${hosts.join(" or ")}).`;
  return null;
}

/** The href for a social link: email addresses get a mailto: prefix. */
export function socialHref(network: SocialNetwork, url: string): string {
  return network === "email" && !url.toLowerCase().startsWith("mailto:") ? `mailto:${url}` : url;
}

/** Fills `{year}` and `{site}` in the bottom line; empty text means the usual copyright line. */
export function footerLine(text: string, siteName: string, year: number): string {
  return (text || "© {year} {site}").replaceAll("{year}", String(year)).replaceAll("{site}", siteName);
}

export const MAX_MENU_ITEMS = 8;
export const MAX_SUBMENU_ITEMS = 8;
export const CARD_VARIANTS = ["classic", "horizontal", "compact", "text"] as const;
export const SECTION_TYPES = [
  "hero",
  "latest",
  "category-feed",
  "popular-categories",
  "featured-authors",
  "text",
  "posts",
  "category-grid",
  "divider",
] as const;
export type SectionType = (typeof SECTION_TYPES)[number];

export const SECTION_LABELS: Record<SectionType, string> = {
  hero: "Hero (newest post)",
  latest: "Latest posts",
  "category-feed": "Category feed",
  "popular-categories": "Categories (chips)",
  "featured-authors": "Authors",
  text: "Text and button",
  posts: "Hand-picked posts",
  "category-grid": "Category grid",
  divider: "Spacer or divider",
};
export const MAX_HOME_SECTIONS = 16;
export const SECTION_BACKGROUNDS = ["plain", "tinted", "accent", "image"] as const;
export const SECTION_BACKGROUND_LABELS: Record<(typeof SECTION_BACKGROUNDS)[number], string> = {
  plain: "Plain",
  tinted: "Tinted",
  accent: "Accent color",
  image: "Image",
};
export const SECTION_SPACINGS = ["compact", "normal", "roomy"] as const;
export const SECTION_ALIGNS = ["left", "center"] as const;
/** Section card style: "theme" follows the theme's card style. */
export const SECTION_CARD_STYLES = ["theme", "flat", "bordered", "raised"] as const;
export const DIVIDER_STYLES = ["line", "space"] as const;
/** Types whose content is a grid, so the number of columns applies. */
export const SECTION_COLUMN_TYPES: readonly SectionType[] = [
  "latest",
  "category-feed",
  "posts",
  "category-grid",
  "featured-authors",
];

const objectId = z.string().regex(/^[a-f0-9]{24}$/, "Invalid id.");
const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a color like #2563eb.");

/** Same-site path (not protocol-relative) or an http(s) URL. */
const linkTarget = z
  .string()
  .trim()
  .min(1)
  .max(300)
  .refine((v) => {
    if (v.startsWith("/")) return !v.startsWith("//") && !v.includes("\\");
    try {
      const u = new URL(v);
      return u.protocol === "https:" || u.protocol === "http:";
    } catch {
      return false;
    }
  }, "Use a path like /about or a full http(s) address.");

/**
 * Site colours a theme may override, per colour mode. Empty (null) keeps the built-in colour
 * of that mode, so a theme only stores what someone actually chose.
 */
export const PALETTE_KEYS = [
  "background",
  "surface",
  "text",
  "muted",
  "border",
  "link",
  "accent2",
  "headerBg",
  "headerText",
  "footerBg",
  "footerText",
] as const;
export type PaletteKey = (typeof PALETTE_KEYS)[number];
export const PALETTE_LABELS: Record<PaletteKey, string> = {
  background: "Page background",
  surface: "Cards and panels",
  text: "Text",
  muted: "Secondary text",
  border: "Borders",
  link: "Links in articles",
  accent2: "Secondary accent",
  headerBg: "Header background",
  headerText: "Header text color",
  footerBg: "Footer background",
  footerText: "Footer text color",
};

const optionalHex = hexColor.nullable().default(null);
const paletteSchema = z.object(
  Object.fromEntries(PALETTE_KEYS.map((k) => [k, optionalHex])) as Record<PaletteKey, typeof optionalHex>,
);
export type Palette = z.infer<typeof paletteSchema>;
export const EMPTY_PALETTE: Palette = Object.fromEntries(PALETTE_KEYS.map((k) => [k, null])) as Palette;

/** The built-in colours of each mode (hex equivalents of the CSS defaults), for contrast checks. */
export const BUILT_IN_COLORS: Record<
  (typeof COLOR_MODES)[number],
  Record<"background" | "surface" | "text" | "muted", string>
> = {
  light: { background: "#ffffff", surface: "#ffffff", text: "#0a0a0a", muted: "#737373" },
  dark: { background: "#0f0a12", surface: "#19121c", text: "#f5ede7", muted: "#b7adb9" },
};

/** The colour each palette slot resolves to (chosen, else derived from the others, else built in). */
export function effectivePalette(
  palette: Palette,
  mode: (typeof COLOR_MODES)[number],
  primary: string,
): Record<Exclude<PaletteKey, "border">, string> {
  const d = BUILT_IN_COLORS[mode];
  const background = palette.background ?? d.background;
  const text = palette.text ?? d.text;
  const muted = palette.muted ?? d.muted;
  return {
    background,
    surface: palette.surface ?? (palette.background ? background : d.surface),
    text,
    muted,
    link: palette.link ?? primary,
    accent2: palette.accent2 ?? primary,
    headerBg: palette.headerBg ?? background,
    headerText: palette.headerText ?? text,
    footerBg: palette.footerBg ?? background,
    footerText: palette.footerText ?? muted,
  };
}

/** Text/background pairs that must stay readable: [text slot, background slot]. */
export const CONTRAST_PAIRS: readonly [PaletteKey, PaletteKey][] = [
  ["text", "background"],
  ["text", "surface"],
  ["muted", "background"],
  ["link", "background"],
  ["headerText", "headerBg"],
  ["footerText", "footerBg"],
];

/**
 * Pairs with too little contrast, counting only pairs where someone chose at least one of the
 * two colours (built-in pairs are fine, and stored themes from before colours existed stay valid).
 */
export function contrastProblems(
  palette: Palette,
  mode: (typeof COLOR_MODES)[number],
  primary: string,
  min = MIN_CONTRAST,
): { fg: PaletteKey; bg: PaletteKey; ratio: number }[] {
  const eff = effectivePalette(palette, mode, primary);
  const out: { fg: PaletteKey; bg: PaletteKey; ratio: number }[] = [];
  for (const [fg, bg] of CONTRAST_PAIRS) {
    if (!palette[fg] && !palette[bg]) continue;
    const ratio = contrastRatio(eff[fg as keyof typeof eff], eff[bg as keyof typeof eff]);
    if (ratio < min) out.push({ fg, bg, ratio });
  }
  return out;
}

/** A library image used as the logo. Width and height are filled in from the library on save. */
const logoSchema = z
  .object({
    mediaId: objectId,
    width: z.number().int().min(1).max(20_000),
    height: z.number().int().min(1).max(20_000),
  })
  .nullable()
  .default(null);
export type ThemeLogo = NonNullable<z.infer<typeof logoSchema>>;

const linkLabel = z.string().trim().min(1, "Enter a label.").max(30);
const navItem = z.object({ label: linkLabel, href: linkTarget });
/** A link field that may be left empty. */
const optionalLink = z.union([z.literal(""), linkTarget]).default("");

/**
 * A top-level menu entry: a link, a dropdown of sub-links, or both (the label links somewhere
 * and a separate button opens the sub-links). One level deep only.
 */
const menuItem = z
  .object({
    label: linkLabel,
    href: optionalLink,
    children: z.array(navItem).max(MAX_SUBMENU_ITEMS).default([]),
  })
  .superRefine((item, ctx) => {
    if (!item.href && item.children.length === 0)
      ctx.addIssue({ code: "custom", path: ["href"], message: "Add a link, or sub-links for a dropdown." });
  });
export type MenuItem = z.infer<typeof menuItem>;

const footerColumn = z.object({
  heading: z.string().trim().min(1, "Enter a heading.").max(40),
  links: z.array(navItem).min(1, "Add at least one link.").max(MAX_SUBMENU_ITEMS),
});

const socialLink = z
  .object({ network: z.enum(SOCIAL_NETWORKS), url: z.string().trim().min(1, "Enter the address.").max(300) })
  .superRefine((link, ctx) => {
    const problem = socialLinkProblem(link.network, link.url);
    if (problem) ctx.addIssue({ code: "custom", path: ["url"], message: problem });
  });
export type SocialLink = z.infer<typeof socialLink>;

/** An optional header button, e.g. "Subscribe". */
const ctaSchema = z
  .object({
    enabled: z.boolean().default(false),
    label: z.string().trim().max(30).default(""),
    href: optionalLink,
  })
  .superRefine((cta, ctx) => {
    if (!cta.enabled) return;
    if (!cta.label) ctx.addIssue({ code: "custom", path: ["label"], message: "Enter the button text." });
    if (!cta.href) ctx.addIssue({ code: "custom", path: ["href"], message: "Enter where the button goes." });
  });

/** A one-line notice above the header. Readers may close it; changing the text shows it again. */
const announcementSchema = z
  .object({
    enabled: z.boolean().default(false),
    text: z.string().trim().max(160).default(""),
    linkLabel: z.string().trim().max(30).default(""),
    href: optionalLink,
    dismissible: z.boolean().default(true),
  })
  .superRefine((a, ctx) => {
    if (!a.enabled) return;
    if (!a.text) ctx.addIssue({ code: "custom", path: ["text"], message: "Enter the announcement." });
    if (a.linkLabel && !a.href)
      ctx.addIssue({ code: "custom", path: ["href"], message: "Enter where the link goes, or clear the link text." });
  });

/** Look of one homepage section. Older themes read as plain sections that follow the theme. */
const sectionStyleSchema = z.object({
  cardStyle: z.enum(SECTION_CARD_STYLES).default("theme"),
  /** Columns for grids; null lets the layout decide. */
  columns: z.number().int().min(1).max(4).nullable().default(null),
  background: z.enum(SECTION_BACKGROUNDS).default("plain"),
  /** Library image for the `image` background; its size comes from the library on save. */
  image: logoSchema,
  spacing: z.enum(SECTION_SPACINGS).default("normal"),
  align: z.enum(SECTION_ALIGNS).default("left"),
});

export const homeSectionSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9-]{1,30}$/),
    type: z.enum(SECTION_TYPES),
    enabled: z.boolean(),
    heading: z.string().trim().max(80).default(""),
    limit: z.number().int().min(1).max(12),
    /** `category-feed` only. */
    categoryId: objectId.nullable().default(null),
    /** `text`: a short paragraph (blank lines start new paragraphs). */
    text: z.string().trim().max(1000).default(""),
    /** `text`: an optional button. */
    button: z.object({ label: z.string().trim().max(30).default(""), href: optionalLink }).prefault({}),
    /** `posts`: chosen posts, in order. */
    postIds: z.array(objectId).max(12).default([]),
    /** `category-grid`: chosen categories; empty shows the categories with most posts. */
    categoryIds: z.array(objectId).max(12).default([]),
    /** `divider`: a line, or empty space only. */
    divider: z.enum(DIVIDER_STYLES).default("line"),
    style: sectionStyleSchema.prefault({}),
  })
  .superRefine((s, ctx) => {
    if (s.type === "text" && !s.heading && !s.text)
      ctx.addIssue({ code: "custom", path: ["text"], message: "Add a heading or some text." });
    if (s.type === "text" && !!s.button.label !== !!s.button.href)
      ctx.addIssue({
        code: "custom",
        path: ["button", s.button.label ? "href" : "label"],
        message: s.button.label ? "Enter where the button goes." : "Enter the button text.",
      });
    if (s.type === "posts" && s.postIds.length === 0)
      ctx.addIssue({ code: "custom", path: ["postIds"], message: "Choose at least one post." });
    if (s.style.background === "image" && !s.style.image)
      ctx.addIssue({ code: "custom", path: ["style", "image"], message: "Choose a background image." });
  });
export type HomeSection = z.infer<typeof homeSectionSchema>;

/** A new section of `type` with every option at its default. */
export function blankSection(type: SectionType, id: string, overrides: Partial<HomeSection> = {}): HomeSection {
  return {
    id,
    type,
    enabled: true,
    heading: "",
    limit: 6,
    categoryId: null,
    text: "",
    button: { label: "", href: "" },
    postIds: [],
    categoryIds: [],
    divider: "line",
    style: { cardStyle: "theme", columns: null, background: "plain", image: null, spacing: "normal", align: "left" },
    ...overrides,
  };
}

export const themeConfigSchema = z
  .object({
    preset: z.enum(THEME_PRESETS),
    site: z.object({
      name: z.string().trim().min(1, "Enter a site name.").max(60),
      description: z.string().trim().max(200).default(""),
    }),
    tokens: z.object({
      primary: hexColor,
      radius: z.enum(RADII),
      contentWidth: z.enum(CONTENT_WIDTHS),
      headingFont: z.enum(FONT_FAMILIES),
      bodyFont: z.enum(FONT_FAMILIES),
      /** Dark switches the public site to the moody palette and its effects; older themes read as light. */
      mode: z.enum(COLOR_MODES).default("light"),
      buttonStyle: z.enum(BUTTON_STYLES).default("rounded"),
      cardStyle: z.enum(CARD_STYLES).default("bordered"),
    }),
    /** Logo, shown in the header and used as the browser tab icon. Older themes have none. */
    branding: z
      .object({
        logo: logoSchema,
        /** Optional version for dark mode (e.g. a light logo on the dark palette). */
        logoDark: logoSchema,
        logoSize: z.enum(LOGO_SIZES).default("md"),
        /** Show the site name next to the logo (always shown when there is no logo). */
        showName: z.boolean().default(true),
        /** Use the logo as the browser tab icon. */
        favicon: z.boolean().default(true),
      })
      .prefault({}),
    /** Colour overrides for each mode; only the active mode's are applied. */
    colors: z.object({ light: paletteSchema.prefault({}), dark: paletteSchema.prefault({}) }).prefault({}),
    header: z.object({
      variant: z.enum(HEADER_VARIANTS),
      sticky: z.boolean(),
      showSearch: z.boolean(),
      /** Where the menu sits in the classic layout (older themes had it between logo and search). */
      menuAlign: z.enum(MENU_ALIGNS).default("center"),
      mobileMenu: z.enum(MOBILE_MENUS).default("inline"),
      cta: ctaSchema.prefault({}),
      announcement: announcementSchema.prefault({}),
    }),
    navigation: z.array(menuItem).max(MAX_MENU_ITEMS),
    homepage: z.object({
      sections: z
        .array(homeSectionSchema)
        .max(MAX_HOME_SECTIONS)
        .refine((list) => new Set(list.map((x) => x.id)).size === list.length, "Each section needs its own id."),
    }),
    listing: z.object({ cardVariant: z.enum(CARD_VARIANTS), perPage: z.number().int().min(6).max(24) }),
    article: z.object({
      showToc: z.boolean(),
      showProgress: z.boolean(),
      showShare: z.boolean(),
      showRelated: z.boolean(),
      showAuthorBox: z.boolean(),
    }),
    footer: z.object({
      layout: z.enum(FOOTER_LAYOUTS).default("simple"),
      /** The bottom line. `{year}` and `{site}` are filled in; empty means "© {year} {site}". */
      text: z.string().trim().max(200).default(""),
      links: z.array(navItem).max(8),
      /** A short description shown with the logo (columns and centered layouts). */
      about: z.string().trim().max(300).default(""),
      showLogo: z.boolean().default(false),
      /** Link columns (columns layout). */
      columns: z.array(footerColumn).max(MAX_FOOTER_COLUMNS).default([]),
      social: z.array(socialLink).max(MAX_SOCIAL_LINKS).default([]),
    }),
  })
  .superRefine((config, ctx) => {
    for (const mode of COLOR_MODES) {
      const palette = config.colors[mode];
      for (const p of contrastProblems(palette, mode, config.tokens.primary)) {
        const field = palette[p.fg] ? p.fg : p.bg;
        ctx.addIssue({
          code: "custom",
          path: ["colors", mode, field],
          message: `${PALETTE_LABELS[p.fg]} on ${PALETTE_LABELS[p.bg].toLowerCase()} is too hard to read (contrast ${p.ratio.toFixed(1)}:1, needs at least ${MIN_CONTRAST}:1).`,
        });
      }
    }
  });
export type ThemeConfig = z.infer<typeof themeConfigSchema>;
export type ThemeConfigInput = z.input<typeof themeConfigSchema>;

export const applyPresetSchema = z.object({ preset: z.enum(THEME_PRESETS) });
export const rollbackThemeSchema = z.object({ version: z.number().int().min(1) });

export interface ThemeVersionDTO {
  version: number;
  publishedAt: string;
  publishedBy: string | null;
  note: string;
}

export interface ThemeAdminState {
  draft: ThemeConfig;
  published: ThemeConfig;
  version: number;
  hasUnpublishedChanges: boolean;
  versions: ThemeVersionDTO[];
}
