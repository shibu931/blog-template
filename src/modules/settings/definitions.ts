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
} as const satisfies Record<string, { permission: Permission; schema: z.ZodObject }>;

export type SettingsKey = keyof typeof SETTINGS;
export type SettingsValue<K extends SettingsKey> = z.infer<(typeof SETTINGS)[K]["schema"]>;
