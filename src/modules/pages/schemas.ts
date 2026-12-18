import { z } from "zod";
import { SLUG_MAX } from "@/lib/slug";

/**
 * Stand-alone pages (About, Contact, Privacy…) served at the site root, e.g. /about.
 * Pure: shared by the admin form and the service.
 */

/**
 * First path segments the application owns. A page can never take one, so it can never hide a
 * real route (tests/unit/pages.test.ts checks this list against src/app).
 */
export const RESERVED_PAGE_SLUGS = [
  "account",
  "admin",
  "api",
  "author",
  "category",
  "content",
  "favicon.ico",
  "media",
  "reset-password",
  "robots.txt",
  "search",
  "sign-in",
  "sign-up",
  "sitemap.xml",
  "sitemaps",
  "t.js",
  "tag",
  // Kept free for the future and for common expectations.
  "feed",
  "rss",
  "login",
  "logout",
  "static",
  "_next",
] as const;

export const PAGE_LAYOUTS = ["standard", "wide", "no-title"] as const;
export type PageLayout = (typeof PAGE_LAYOUTS)[number];
export const PAGE_LAYOUT_LABELS: Record<PageLayout, string> = {
  standard: "Standard (title, reading width)",
  wide: "Wide (title, full width)",
  "no-title": "No title (the content starts the page)",
};

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const pageSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, "Enter an address.")
  .max(SLUG_MAX, `At most ${SLUG_MAX} characters.`)
  .regex(SLUG_PATTERN, "Use lowercase letters, numbers and single hyphens.")
  .refine((s) => !(RESERVED_PAGE_SLUGS as readonly string[]).includes(s), "That address belongs to the site itself.");

const objectId = z.string().regex(/^[a-f0-9]{24}$/, "Invalid id.");

/** What the editor sends. The body is checked again on the server (editor/validate.ts). */
export const savePageSchema = z.object({
  id: objectId.optional(),
  /** The version the form was loaded at; a newer one on the server means someone else saved. */
  version: z.number().int().min(0).optional(),
  title: z.string().trim().min(1, "Enter a title.").max(120),
  slug: pageSlugSchema,
  layout: z.enum(PAGE_LAYOUTS).default("standard"),
  body: z.unknown(),
  contactForm: z.boolean().default(false),
  seoTitle: z.string().trim().max(70).default(""),
  seoDescription: z.string().trim().max(170).default(""),
  noindex: z.boolean().default(false),
});
export type SavePageInput = z.input<typeof savePageSchema>;

export const pageIdSchema = z.object({ id: objectId });
export const restorePageRevisionSchema = z.object({ id: objectId, revision: z.number().int().min(1) });
export const addPageToMenuSchema = z.object({ id: objectId, target: z.enum(["header", "footer"]) });
export const confirmReviewSchema = z.object({ id: objectId });

export const STARTER_PAGES = ["about", "contact", "privacy"] as const;
export type StarterPage = (typeof STARTER_PAGES)[number];
