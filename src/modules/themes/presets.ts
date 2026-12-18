import { EMPTY_PALETTE, type HomeSection, type ThemeConfig, type ThemePreset } from "./schemas";

const section = (
  id: string,
  type: HomeSection["type"],
  heading: string,
  limit: number,
  enabled = true,
): HomeSection => ({ id, type, enabled, heading, limit, categoryId: null });

const base: Omit<ThemeConfig, "preset" | "tokens" | "header" | "homepage" | "listing"> = {
  site: { name: "Blog", description: "" },
  navigation: [{ label: "All posts", href: "/content" }],
  article: { showToc: true, showProgress: true, showShare: true, showRelated: true, showAuthorBox: true },
  footer: { text: "", links: [] },
  branding: { logo: null, logoDark: null, logoSize: "md", showName: true, favicon: true },
  colors: { light: { ...EMPTY_PALETTE }, dark: { ...EMPTY_PALETTE } },
};

/** The six built-in starting points. Applying one replaces everything except the site identity. */
export const PRESETS: Record<ThemePreset, ThemeConfig> = {
  "minimal-editorial": {
    ...base,
    preset: "minimal-editorial",
    tokens: {
      primary: "#1f2937",
      radius: "sm",
      contentWidth: "narrow",
      headingFont: "serif",
      bodyFont: "serif",
      mode: "light",
      buttonStyle: "square",
      cardStyle: "flat",
    },
    header: { variant: "centered", sticky: false, showSearch: true },
    homepage: { sections: [section("latest", "latest", "Latest", 10)] },
    listing: { cardVariant: "text", perPage: 12 },
  },
  "modern-magazine": {
    ...base,
    preset: "modern-magazine",
    tokens: {
      primary: "#dc2626",
      radius: "md",
      contentWidth: "wide",
      headingFont: "playfair",
      bodyFont: "inter",
      mode: "light",
      buttonStyle: "rounded",
      cardStyle: "raised",
    },
    header: { variant: "classic", sticky: true, showSearch: true },
    homepage: {
      sections: [
        section("hero", "hero", "", 1),
        section("latest", "latest", "Latest stories", 8),
        section("categories", "popular-categories", "Browse by topic", 8),
        section("authors", "featured-authors", "Our writers", 6),
      ],
    },
    listing: { cardVariant: "classic", perPage: 12 },
  },
  "tech-blog": {
    ...base,
    preset: "tech-blog",
    tokens: {
      primary: "#2563eb",
      radius: "md",
      contentWidth: "normal",
      headingFont: "space-grotesk",
      bodyFont: "inter",
      mode: "light",
      buttonStyle: "rounded",
      cardStyle: "bordered",
    },
    header: { variant: "classic", sticky: true, showSearch: true },
    homepage: {
      sections: [
        section("latest", "latest", "Latest posts", 8),
        section("categories", "popular-categories", "Topics", 8),
      ],
    },
    listing: { cardVariant: "horizontal", perPage: 10 },
  },
  personal: {
    ...base,
    preset: "personal",
    tokens: {
      primary: "#7c3aed",
      radius: "lg",
      contentWidth: "narrow",
      headingFont: "dm-sans",
      bodyFont: "lora",
      mode: "light",
      buttonStyle: "pill",
      cardStyle: "flat",
    },
    header: { variant: "minimal", sticky: false, showSearch: false },
    homepage: { sections: [section("latest", "latest", "Writing", 12)] },
    listing: { cardVariant: "text", perPage: 12 },
  },
  "news-portal": {
    ...base,
    preset: "news-portal",
    tokens: {
      primary: "#0f766e",
      radius: "none",
      contentWidth: "wide",
      headingFont: "merriweather",
      bodyFont: "inter",
      mode: "light",
      buttonStyle: "square",
      cardStyle: "bordered",
    },
    header: { variant: "classic", sticky: true, showSearch: true },
    homepage: {
      sections: [
        section("hero", "hero", "", 1),
        section("latest", "latest", "Top stories", 10),
        section("categories", "popular-categories", "Sections", 10),
      ],
    },
    listing: { cardVariant: "compact", perPage: 16 },
  },
  docs: {
    ...base,
    preset: "docs",
    tokens: {
      primary: "#0369a1",
      radius: "sm",
      contentWidth: "normal",
      headingFont: "inter",
      bodyFont: "inter",
      mode: "light",
      buttonStyle: "rounded",
      cardStyle: "bordered",
    },
    header: { variant: "minimal", sticky: true, showSearch: true },
    homepage: {
      sections: [
        section("categories", "popular-categories", "Guides", 12),
        section("latest", "latest", "Recently updated", 6),
      ],
    },
    listing: { cardVariant: "compact", perPage: 20 },
    article: { showToc: true, showProgress: false, showShare: false, showRelated: true, showAuthorBox: false },
  },
  midnight: {
    ...base,
    preset: "midnight",
    tokens: {
      primary: "#f0506e",
      radius: "lg",
      contentWidth: "normal",
      headingFont: "serif",
      bodyFont: "sans",
      mode: "dark",
      buttonStyle: "pill",
      cardStyle: "raised",
    },
    header: { variant: "classic", sticky: true, showSearch: true },
    homepage: {
      sections: [
        section("hero", "hero", "", 1),
        section("latest", "latest", "Latest stories", 8),
        section("categories", "popular-categories", "Explore", 10),
        section("authors", "featured-authors", "Storytellers", 6),
      ],
    },
    listing: { cardVariant: "classic", perPage: 12 },
  },
};

export const DEFAULT_PRESET: ThemePreset = "minimal-editorial";

/** A copy of the preset that keeps the given site identity (name, description, logo). */
export function presetConfig(
  preset: ThemePreset,
  site?: ThemeConfig["site"],
  branding?: ThemeConfig["branding"],
): ThemeConfig {
  const config = structuredClone(PRESETS[preset]);
  if (site) config.site = site;
  if (branding) config.branding = structuredClone(branding);
  return config;
}
