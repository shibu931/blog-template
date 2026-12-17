import { z } from "zod";
import type { Permission } from "@/modules/rbac/shared";

/**
 * Typed settings groups stored in `websiteSettings` (one document per key).
 * Each group declares its schema (with defaults, so a missing document means "defaults")
 * and the permission required to change it. Later phases add groups here.
 */
export const SETTINGS = {
  auth: {
    permission: "settings.site",
    schema: z.object({
      /** Whether visitors can create Registered User accounts themselves. */
      registrationOpen: z.boolean().default(true),
    }),
  },
  workflow: {
    permission: "settings.site",
    schema: z.object({
      /**
       * When on (default), authors without `post.publish.own` must submit posts for review.
       * When off, an author may publish (or schedule, with `post.schedule`) their own posts directly.
       */
      requireReview: z.boolean().default(true),
      /** When on, approving a submission publishes it immediately (no separate publish step). */
      publishOnApprove: z.boolean().default(false),
    }),
  },
  analytics: {
    permission: "settings.site",
    schema: z.object({
      /** Turn first-party collection off; existing data stays. */
      enabled: z.boolean().default(true),
    }),
  },
  comments: {
    permission: "settings.site",
    schema: z.object({
      /** Turn commenting off site-wide (existing comments stay visible). */
      enabled: z.boolean().default(true),
      /**
       * `first`: a user's first comment is held for approval, later ones publish (default);
       * `all`: every comment is held; `none`: nothing is held (links and edits still are).
       */
      moderation: z.enum(["first", "all", "none"]).default("first"),
      /** Comments with more links than this are held for review. */
      maxLinks: z.number().int().min(0).max(10).default(2),
    }),
  },
  moderation: {
    permission: "moderation.rules.manage",
    schema: z.object({
      /** Turn automatic analysis off; user reports and manual review keep working. */
      enabled: z.boolean().default(true),
      /** Scores from here are queued for review with a badge. */
      mediumThreshold: z.number().int().min(5).max(95).default(35),
      /** Scores from here are queued as high priority; comments are also held. */
      highThreshold: z.number().int().min(10).max(100).default(70),
      /** Share of matching 5-word phrases (0.5–0.95) that counts as a near duplicate. */
      duplicateSimilarity: z.number().min(0.5).max(0.95).default(0.7),
      /** Articles shorter than this many words get a "thin content" signal. */
      thinContentWords: z.number().int().min(20).max(1000).default(120),
      /** Extra phrases that raise the spam score (case-insensitive, whole words). */
      blockedPhrases: z.array(z.string().trim().min(3).max(60)).max(100).default([]),
    }),
  },
  seo: {
    permission: "seo.manage",
    schema: z.object({
      /** When off, robots.txt disallows everything (a staging switch); noindex flags are unaffected. */
      allowIndexing: z.boolean().default(true),
      /** Extra path prefixes crawlers should not visit (each starts with "/"). */
      extraDisallow: z
        .array(
          z
            .string()
            .trim()
            .regex(/^\/[^\s]*$/, "Must start with / and contain no spaces.")
            .max(200),
        )
        .max(50)
        .default([]),
      /** Profiles of the site (https URLs) listed as `sameAs` in Organization structured data. */
      sameAs: z
        .array(z.url({ protocol: /^https$/ }).max(300))
        .max(20)
        .default([]),
    }),
  },
} as const satisfies Record<string, { permission: Permission; schema: z.ZodObject }>;

export type SettingsKey = keyof typeof SETTINGS;
export type SettingsValue<K extends SettingsKey> = z.infer<(typeof SETTINGS)[K]["schema"]>;
