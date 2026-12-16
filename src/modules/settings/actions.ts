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
