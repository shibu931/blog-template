import "server-only";
import { Types } from "mongoose";
import { categoryExists } from "@/modules/categories";
import { recordAudit } from "@/modules/audit";
import { can, type Actor } from "@/modules/rbac";
import { withTransaction } from "@/server/db/transaction";
import { errors } from "@/server/errors";
import { Themes } from "./model";
import { DEFAULT_PRESET, presetConfig } from "./presets";
import {
  applyPresetSchema,
  rollbackThemeSchema,
  themeConfigSchema,
  type ThemeAdminState,
  type ThemeConfig,
} from "./schemas";

const KEY = "site";
const MAX_VERSIONS = 20;

type ThemeDoc = {
  draft: unknown;
  published: unknown;
  version: number;
  versions: { version: number; config: unknown; publishedAt: Date; publishedBy: Types.ObjectId | null; note: string }[];
};

function parseConfig(raw: unknown): ThemeConfig | null {
  const parsed = themeConfigSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

const fallback = () => presetConfig(DEFAULT_PRESET);

async function loadDoc(): Promise<ThemeDoc | null> {
  return Themes().findOne({ key: KEY }).lean<ThemeDoc>();
}

/** What the public site renders. Never throws on bad stored data: it falls back to the default preset. */
export async function getPublishedTheme(): Promise<ThemeConfig> {
  const doc = await loadDoc();
  return parseConfig(doc?.published) ?? fallback();
}

function requireEdit(actor: Actor): void {
  if (!can(actor, "theme.edit")) throw errors.forbidden();
}
function requirePublish(actor: Actor): void {
  if (!can(actor, "theme.publish")) throw errors.forbidden();
}

/** The draft is what the admin edits and what preview mode renders. */
export async function getDraftTheme(actor: Actor): Promise<ThemeConfig> {
  requireEdit(actor);
  const doc = await loadDoc();
  return parseConfig(doc?.draft) ?? parseConfig(doc?.published) ?? fallback();
}

export async function getThemeAdminState(actor: Actor): Promise<ThemeAdminState> {
  requireEdit(actor);
  const doc = await loadDoc();
  const published = parseConfig(doc?.published) ?? fallback();
  const draft = parseConfig(doc?.draft) ?? published;
  return {
    draft,
    published,
    version: doc?.version ?? 0,
    hasUnpublishedChanges: JSON.stringify(draft) !== JSON.stringify(published),
    versions: (doc?.versions ?? [])
      .slice()
      .sort((a, b) => b.version - a.version)
      .map((v) => ({
        version: v.version,
        publishedAt: v.publishedAt.toISOString(),
        publishedBy: v.publishedBy ? v.publishedBy.toString() : null,
        note: v.note,
      })),
  };
}

/** Section category references must exist; everything else is covered by the schema. */
async function validateReferences(config: ThemeConfig): Promise<void> {
  for (const [i, s] of config.homepage.sections.entries()) {
    if (s.categoryId && !(await categoryExists(s.categoryId))) {
      throw errors.validation("A section refers to a category that doesn't exist.", {
        [`homepage.sections.${i}.categoryId`]: ["Choose an existing category."],
      });
    }
  }
}

export async function saveThemeDraft(actor: Actor, input: unknown): Promise<ThemeConfig> {
  requireEdit(actor);
  const config = themeConfigSchema.parse(input);
  await validateReferences(config);
  await Themes().updateOne({ key: KEY }, { $set: { draft: config }, $setOnInsert: { key: KEY } }, { upsert: true });
  await recordAudit({ actor, action: "theme.draft_saved", targetType: "theme", targetId: KEY });
  return config;
}

/** Replaces the draft with a preset, keeping the site name and description. */
export async function applyThemePreset(actor: Actor, input: unknown): Promise<ThemeConfig> {
  requireEdit(actor);
  const { preset } = applyPresetSchema.parse(input);
  const current = await getDraftTheme(actor);
  const config = presetConfig(preset, current.site);
  await Themes().updateOne({ key: KEY }, { $set: { draft: config }, $setOnInsert: { key: KEY } }, { upsert: true });
  await recordAudit({ actor, action: "theme.preset_applied", targetType: "theme", targetId: KEY, meta: { preset } });
  return config;
}

/** Publishes the draft: it becomes the live theme and a history entry. */
export async function publishTheme(actor: Actor): Promise<{ version: number }> {
  requirePublish(actor);
  return withTransaction(async (session) => {
    const doc = await Themes().findOne({ key: KEY }).session(session).lean<ThemeDoc>();
    const config = parseConfig(doc?.draft);
    if (!config) throw errors.unprocessable("There is no draft to publish.");
    await validateReferences(config);
    const version = (doc?.version ?? 0) + 1;
    await Themes().updateOne(
      { key: KEY },
      {
        $set: { published: config, draft: config, version },
        $push: {
          versions: {
            $each: [
              { version, config, publishedAt: new Date(), publishedBy: new Types.ObjectId(actor.userId), note: "" },
            ],
            $slice: -MAX_VERSIONS,
          },
        },
        $setOnInsert: { key: KEY },
      },
      { upsert: true, session },
    );
    await recordAudit(
      { actor, action: "theme.published", targetType: "theme", targetId: KEY, meta: { version } },
      session,
    );
    return { version };
  });
}

/** Publishes an earlier version again as a new version (history is never rewritten). */
export async function rollbackTheme(actor: Actor, input: unknown): Promise<{ version: number }> {
  requirePublish(actor);
  const { version: target } = rollbackThemeSchema.parse(input);
  return withTransaction(async (session) => {
    const doc = await Themes().findOne({ key: KEY }).session(session).lean<ThemeDoc>();
    const entry = doc?.versions.find((v) => v.version === target);
    const config = entry ? parseConfig(entry.config) : null;
    if (!doc || !config) throw errors.notFound("That version isn't available.");
    const version = doc.version + 1;
    await Themes().updateOne(
      { key: KEY },
      {
        $set: { published: config, draft: config, version },
        $push: {
          versions: {
            $each: [
              {
                version,
                config,
                publishedAt: new Date(),
                publishedBy: new Types.ObjectId(actor.userId),
                note: `Restored version ${target}`,
              },
            ],
            $slice: -MAX_VERSIONS,
          },
        },
      },
      { session },
    );
    await recordAudit(
      { actor, action: "theme.rolled_back", targetType: "theme", targetId: KEY, meta: { from: target, version } },
      session,
    );
    return { version };
  });
}
