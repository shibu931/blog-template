"use server";

import { revalidatePath, updateTag } from "next/cache";
import { defineAction } from "@/server/actions/define-action";
import { applyPresetSchema, rollbackThemeSchema, themeConfigSchema } from "./schemas";
import { applyThemePreset, publishTheme, rollbackTheme, saveThemeDraft } from "./service";
import { z } from "zod";

const refresh = () => {
  revalidatePath("/admin/theme");
};

export const saveThemeDraftAction = defineAction({
  name: "themes.saveDraft",
  access: { permissions: ["theme.edit"] },
  input: themeConfigSchema,
  rateLimit: { limit: 60, windowMs: 60 * 60_000 },
  handler: async ({ input, auth }) => {
    await saveThemeDraft(auth.actor, input);
    refresh();
    return null;
  },
});

export const applyThemePresetAction = defineAction({
  name: "themes.applyPreset",
  access: { permissions: ["theme.edit"] },
  input: applyPresetSchema,
  rateLimit: { limit: 30, windowMs: 60 * 60_000 },
  handler: async ({ input, auth }) => {
    await applyThemePreset(auth.actor, input);
    refresh();
    return null;
  },
});

export const publishThemeAction = defineAction({
  name: "themes.publish",
  access: { permissions: ["theme.publish"] },
  input: z.object({}),
  rateLimit: { limit: 30, windowMs: 60 * 60_000 },
  handler: async ({ auth }) => {
    const result = await publishTheme(auth.actor);
    updateTag("theme");
    refresh();
    return result;
  },
});

export const rollbackThemeAction = defineAction({
  name: "themes.rollback",
  access: { permissions: ["theme.publish"] },
  input: rollbackThemeSchema,
  rateLimit: { limit: 30, windowMs: 60 * 60_000 },
  handler: async ({ input, auth }) => {
    const result = await rollbackTheme(auth.actor, input);
    updateTag("theme");
    refresh();
    return result;
  },
});
