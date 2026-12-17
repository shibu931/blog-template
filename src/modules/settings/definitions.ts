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
} as const satisfies Record<string, { permission: Permission; schema: z.ZodObject }>;

export type SettingsKey = keyof typeof SETTINGS;
export type SettingsValue<K extends SettingsKey> = z.infer<(typeof SETTINGS)[K]["schema"]>;
