import "server-only";
import { Schema } from "mongoose";
import { recordAudit } from "@/modules/audit";
import { can, type Actor } from "@/modules/rbac";
import { withTransaction } from "@/server/db/transaction";
import { defineModel } from "@/server/db/model";
import { errors } from "@/server/errors";
import { SETTINGS, type SettingsKey, type SettingsValue } from "./definitions";

const settingsSchema = new Schema(
  {
    key: { type: String, required: true },
    value: { type: Schema.Types.Mixed, required: true },
    // No default: upserts set it with $inc (a default would conflict with $inc on insert).
    version: { type: Number, required: true },
    updatedBy: { type: Schema.Types.ObjectId, default: null },
  },
  { timestamps: true, collection: "websiteSettings", minimize: false },
);
settingsSchema.index({ key: 1 }, { unique: true });

export const WebsiteSettings = defineModel("content", "WebsiteSetting", settingsSchema, "websiteSettings");

const TTL_MS = 30_000;
const g = globalThis as unknown as { __settingsCache?: Map<string, { value: unknown; at: number }> };
const cache: Map<string, { value: unknown; at: number }> = (g.__settingsCache ??= new Map());

export function invalidateSettingsCache(): void {
  cache.clear();
}

/** Current settings for a group, with defaults applied. Cached per instance for 30 s. */
export async function getSettings<K extends SettingsKey>(key: K): Promise<SettingsValue<K>> {
  const hit = cache.get(key);
  if (hit && performance.now() - hit.at < TTL_MS) return hit.value as SettingsValue<K>;
  const doc = await WebsiteSettings().findOne({ key }).lean();
  // Stored values are re-validated; unknown/invalid fields fall back to defaults.
  const parsed = SETTINGS[key].schema.safeParse(doc?.value ?? {});
  const value = (parsed.success ? parsed.data : SETTINGS[key].schema.parse({})) as SettingsValue<K>;
  cache.set(key, { value, at: performance.now() });
  return value;
}

export async function updateSettings<K extends SettingsKey>(
  actor: Actor,
  key: K,
  input: unknown,
): Promise<SettingsValue<K>> {
  const def = SETTINGS[key];
  if (!can(actor, def.permission)) throw errors.forbidden();
  const value = def.schema.parse(input) as SettingsValue<K>;
  if (key === "moderation") {
    const m = value as SettingsValue<"moderation">;
    if (m.highThreshold <= m.mediumThreshold) {
      throw errors.validation("Check the highlighted fields.", {
        highThreshold: ["The high threshold must be above the medium one."],
      });
    }
  }
  const before = await getSettings(key);
  await withTransaction(async (session) => {
    await WebsiteSettings().updateOne(
      { key },
      { $set: { value, updatedBy: actor.userId }, $inc: { version: 1 } },
      { upsert: true, session },
    );
    await recordAudit(
      { actor, action: "settings.updated", targetType: "settings", targetId: key, changes: { value: [before, value] } },
      session,
    );
  });
  invalidateSettingsCache();
  return value;
}
