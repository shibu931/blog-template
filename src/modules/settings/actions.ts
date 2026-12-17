"use server";

import { revalidatePath } from "next/cache";
import { defineAction } from "@/server/actions/define-action";
import { SETTINGS } from "./definitions";
import { updateSettings } from "./service";

export const updateAuthSettingsAction = defineAction({
  name: "settings.updateAuth",
  access: { permissions: [SETTINGS.auth.permission] },
  input: SETTINGS.auth.schema,
  handler: async ({ input, auth }) => {
    const value = await updateSettings(auth.actor, "auth", input);
    revalidatePath("/admin/settings");
    return value;
  },
});

export const updateWorkflowSettingsAction = defineAction({
  name: "settings.updateWorkflow",
  access: { permissions: [SETTINGS.workflow.permission] },
  input: SETTINGS.workflow.schema,
  handler: async ({ input, auth }) => {
    const value = await updateSettings(auth.actor, "workflow", input);
    revalidatePath("/admin/settings");
    return value;
  },
});

export const updateCommentSettingsAction = defineAction({
  name: "settings.updateComments",
  access: { permissions: [SETTINGS.comments.permission] },
  input: SETTINGS.comments.schema,
  handler: async ({ input, auth }) => {
    const value = await updateSettings(auth.actor, "comments", input);
    revalidatePath("/admin/settings");
    return value;
  },
});

export const updateAnalyticsSettingsAction = defineAction({
  name: "settings.updateAnalytics",
  access: { permissions: [SETTINGS.analytics.permission] },
  input: SETTINGS.analytics.schema,
  handler: async ({ input, auth }) => {
    const value = await updateSettings(auth.actor, "analytics", input);
    revalidatePath("/admin/settings");
    return value;
  },
});

export const updateModerationSettingsAction = defineAction({
  name: "settings.updateModeration",
  access: { permissions: [SETTINGS.moderation.permission] },
  input: SETTINGS.moderation.schema.refine((v) => v.highThreshold > v.mediumThreshold, {
    message: "The high threshold must be above the medium one.",
    path: ["highThreshold"],
  }),
  handler: async ({ input, auth }) => {
    const value = await updateSettings(auth.actor, "moderation", input);
    revalidatePath("/admin/settings");
    revalidatePath("/admin/moderation");
    return value;
  },
});

export const updateSeoSettingsAction = defineAction({
  name: "settings.updateSeo",
  access: { permissions: [SETTINGS.seo.permission] },
  input: SETTINGS.seo.schema,
  handler: async ({ input, auth }) => {
    const value = await updateSettings(auth.actor, "seo", input);
    revalidatePath("/admin/seo");
    return value;
  },
});
