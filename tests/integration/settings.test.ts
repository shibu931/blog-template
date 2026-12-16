import { beforeEach, describe, expect, it } from "vitest";
import { AuditLogs } from "@/modules/audit";
import { getSettings, invalidateSettingsCache, updateSettings, WebsiteSettings } from "@/modules/settings";
import { isAppError } from "@/server/errors";
import { resetDatabases } from "../support/db";
import { makeActor, setupRbac } from "../support/factories";

describe("settings", () => {
  beforeEach(async () => {
    await resetDatabases();
    await setupRbac();
    invalidateSettingsCache();
  });

  it("returns defaults when nothing is stored", async () => {
    expect(await getSettings("auth")).toEqual({ registrationOpen: true });
  });

  it("updates with permission, versions and audits the change", async () => {
    const { actor } = await makeActor("admin");
    await updateSettings(actor, "auth", { registrationOpen: false });
    await updateSettings(actor, "auth", { registrationOpen: true });
    expect(await getSettings("auth")).toEqual({ registrationOpen: true });
    expect((await WebsiteSettings().findOne({ key: "auth" }).lean())?.version).toBe(2);
    expect(await AuditLogs().countDocuments({ action: "settings.updated" })).toBe(2);
  });

  it("rejects actors without the permission and invalid values", async () => {
    const { actor: mod } = await makeActor("moderator");
    const err = await updateSettings(mod, "auth", { registrationOpen: false }).catch((e: unknown) => e);
    expect(isAppError(err) && err.code).toBe("FORBIDDEN");

    const { actor } = await makeActor("admin");
    await expect(updateSettings(actor, "auth", { registrationOpen: "yes" })).rejects.toThrow();
  });

  it("falls back to defaults if the stored document is invalid", async () => {
    await WebsiteSettings().create({ key: "auth", value: { registrationOpen: "corrupt" }, version: 1 });
    expect(await getSettings("auth")).toEqual({ registrationOpen: true });
  });
});
