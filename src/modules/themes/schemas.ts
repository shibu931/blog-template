import { z } from "zod";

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

export const FONT_FAMILIES = ["sans", "serif"] as const;
export const RADII = ["none", "sm", "md", "lg", "xl"] as const;
export const CONTENT_WIDTHS = ["narrow", "normal", "wide"] as const;
export const COLOR_MODES = ["light", "dark"] as const;
export const HEADER_VARIANTS = ["classic", "centered", "minimal"] as const;
export const CARD_VARIANTS = ["classic", "horizontal", "compact", "text"] as const;
export const SECTION_TYPES = ["hero", "latest", "category-feed", "popular-categories", "featured-authors"] as const;

export const SECTION_LABELS: Record<(typeof SECTION_TYPES)[number], string> = {
  hero: "Hero (newest post)",
  latest: "Latest posts",
  "category-feed": "Category feed",
  "popular-categories": "Categories",
  "featured-authors": "Authors",
};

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

const navItem = z.object({ label: z.string().trim().min(1, "Enter a label.").max(30), href: linkTarget });

export const homeSectionSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]{1,30}$/),
  type: z.enum(SECTION_TYPES),
  enabled: z.boolean(),
  heading: z.string().trim().max(80).default(""),
  limit: z.number().int().min(1).max(12),
  /** `category-feed` only. */
  categoryId: objectId.nullable().default(null),
});
export type HomeSection = z.infer<typeof homeSectionSchema>;

export const themeConfigSchema = z.object({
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
  }),
  header: z.object({
    variant: z.enum(HEADER_VARIANTS),
    sticky: z.boolean(),
    showSearch: z.boolean(),
  }),
  navigation: z.array(navItem).max(8),
  homepage: z.object({ sections: z.array(homeSectionSchema).max(10) }),
  listing: z.object({ cardVariant: z.enum(CARD_VARIANTS), perPage: z.number().int().min(6).max(24) }),
  article: z.object({
    showToc: z.boolean(),
    showProgress: z.boolean(),
    showShare: z.boolean(),
    showRelated: z.boolean(),
    showAuthorBox: z.boolean(),
  }),
  footer: z.object({ text: z.string().trim().max(200).default(""), links: z.array(navItem).max(8) }),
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
