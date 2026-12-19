import "server-only";
import { Types } from "mongoose";
import { categoryExists } from "@/modules/categories";
import { recordAudit } from "@/modules/audit";
import { getMediaByIds } from "@/modules/media";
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

const LOGO_SLOTS = ["logo", "logoDark"] as const;

/** Every library image the theme uses: logos and section backgrounds. */
function themeMediaIds(config: ThemeConfig): string[] {
  return [
    ...LOGO_SLOTS.flatMap((k) => (config.branding[k] ? [config.branding[k].mediaId] : [])),
    ...config.homepage.sections.flatMap((s) => (s.style.image ? [s.style.image.mediaId] : [])),
  ];
}

/**
 * Logos and section images must be library images; their stored size is taken from the
 * library (never from the client). `strict` refuses a missing image; otherwise (restoring an
 * old version) it is dropped.
 */
async function resolveMedia(config: ThemeConfig, strict: boolean): Promise<ThemeConfig> {
  const ids = themeMediaIds(config);
  if (ids.length === 0) return config;
  const media = await getMediaByIds(ids);
  const branding = { ...config.branding };
  for (const slot of LOGO_SLOTS) {
    const current = branding[slot];
    if (!current) continue;
    const m = media.get(current.mediaId);
    if (!m) {
      if (strict) {
        throw errors.validation("The logo image is no longer in the media library.", {
          [`branding.${slot}`]: ["Choose another image."],
        });
      }
      branding[slot] = null;
      continue;
    }
    branding[slot] = { mediaId: m.id, width: m.width, height: m.height };
  }
  const sections = config.homepage.sections.map((s, i) => {
    const image = s.style.image;
    if (!image) return s;
    const m = media.get(image.mediaId);
    if (!m) {
      if (strict) {
        throw errors.validation("A section's background image is no longer in the media library.", {
          [`homepage.sections.${i}.style.image`]: ["Choose another image."],
        });
      }
      return {
        ...s,
        style: {
          ...s.style,
          image: null,
          background: s.style.background === "image" ? ("plain" as const) : s.style.background,
        },
      };
    }
    return { ...s, style: { ...s.style, image: { mediaId: m.id, width: m.width, height: m.height } } };
  });
  return { ...config, branding, homepage: { ...config.homepage, sections } };
}

/** True when the draft or live theme uses the image (logo or section background); the library then refuses to delete it. */
export async function isMediaUsedByTheme(mediaId: string): Promise<boolean> {
  const doc = await loadDoc();
  return [doc?.draft, doc?.published].some((raw) => {
    const config = parseConfig(raw);
    return !!config && themeMediaIds(config).includes(mediaId);
  });
}

/** Section category references must exist; everything else is covered by the schema. */
async function validateReferences(config: ThemeConfig): Promise<void> {
  for (const [i, s] of config.homepage.sections.entries()) {
    if (s.categoryId && !(await categoryExists(s.categoryId))) {
      throw errors.validation("A section refers to a category that doesn't exist.", {
        [`homepage.sections.${i}.categoryId`]: ["Choose an existing category."],
      });
    }
    for (const id of s.categoryIds) {
      if (!(await categoryExists(id))) {
        throw errors.validation("A section refers to a category that doesn't exist.", {
          [`homepage.sections.${i}.categoryIds`]: ["Remove the category that no longer exists."],
        });
      }
    }
  }
}

export async function saveThemeDraft(actor: Actor, input: unknown): Promise<ThemeConfig> {
  requireEdit(actor);
  const config = await resolveMedia(themeConfigSchema.parse(input), true);
  await validateReferences(config);
  await Themes().updateOne({ key: KEY }, { $set: { draft: config }, $setOnInsert: { key: KEY } }, { upsert: true });
  await recordAudit({ actor, action: "theme.draft_saved", targetType: "theme", targetId: KEY });
  return config;
}

/**
 * Adds a link to the draft's header menu or footer links (e.g. a new page), unless a link to
 * the same address is already there. The theme still needs publishing.
 */
export async function addThemeMenuLink(
  actor: Actor,
  target: "header" | "footer",
  link: { label: string; href: string },
): Promise<{ added: boolean }> {
  requireEdit(actor);
  const draft = await getDraftTheme(actor);
  const label = link.label.trim().slice(0, 30);
  const list = target === "header" ? draft.navigation : draft.footer.links;
  if (list.some((l) => l.href === link.href)) return { added: false };
  if (list.length >= 8) {
    throw errors.unprocessable(
      `The ${target === "header" ? "header menu" : "footer"} already has 8 links. Remove one in Theme first.`,
    );
  }
  const next = structuredClone(draft);
  if (target === "header") next.navigation.push({ label, href: link.href, children: [] });
  else next.footer.links.push({ label, href: link.href });
  await saveThemeDraft(actor, next);
  return { added: true };
}

/** Replaces the draft with a preset, keeping the site name and description. */
export async function applyThemePreset(actor: Actor, input: unknown): Promise<ThemeConfig> {
  requireEdit(actor);
  const { preset } = applyPresetSchema.parse(input);
  const current = await getDraftTheme(actor);
  const config = presetConfig(preset, current);
  await Themes().updateOne({ key: KEY }, { $set: { draft: config }, $setOnInsert: { key: KEY } }, { upsert: true });
  await recordAudit({ actor, action: "theme.preset_applied", targetType: "theme", targetId: KEY, meta: { preset } });
  return config;
}

/** Publishes the draft: it becomes the live theme and a history entry. */
export async function publishTheme(actor: Actor): Promise<{ version: number }> {
  requirePublish(actor);
  return withTransaction(async (session) => {
    const doc = await Themes().findOne({ key: KEY }).session(session).lean<ThemeDoc>();
    const parsed = parseConfig(doc?.draft);
    if (!parsed) throw errors.unprocessable("There is no draft to publish.");
    const config = await resolveMedia(parsed, true);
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
    const parsed = entry ? parseConfig(entry.config) : null;
    if (!doc || !parsed) throw errors.notFound("That version isn't available.");
    const config = await resolveMedia(parsed, false);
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
