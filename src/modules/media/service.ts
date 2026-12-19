import "server-only";
import { createHash } from "node:crypto";
import { Types } from "mongoose";
import { recordAudit } from "@/modules/audit";
import { can, type Actor } from "@/modules/rbac";
import { errors } from "@/server/errors";
import { storage } from "@/server/storage";
import { Media } from "./model";
import { processImage } from "./processing";
import { listMediaSchema, updateMediaSchema, type ListMediaInput } from "./schemas";
import type { MediaDTO } from "./shared";

type MediaDoc = {
  _id: Types.ObjectId;
  ownerUserId: Types.ObjectId;
  originalName: string;
  mime: string;
  size: number;
  checksum: string;
  width: number;
  height: number;
  variants: { width: number; height: number; key: string; size: number; format: string }[];
  alt: string;
  caption: string;
  title: string;
  credit: string;
  tags: string[];
  createdAt: Date;
};

const toDTO = (m: MediaDoc): MediaDTO => ({
  id: m._id.toString(),
  ownerUserId: m.ownerUserId.toString(),
  originalName: m.originalName,
  mime: m.mime,
  size: m.size,
  width: m.width,
  height: m.height,
  alt: m.alt,
  caption: m.caption,
  title: m.title,
  credit: m.credit,
  tags: m.tags,
  createdAt: m.createdAt.toISOString(),
});

const canManageAny = (actor: Actor) => can(actor, "media.manage.any");
const canSeeLibrary = (actor: Actor) => canManageAny(actor) || can(actor, "media.manage.own");

/** A stored name is only ever a label: strip paths, control characters and length. */
function cleanName(name: string): string {
  const base =
    name
      .split(/[\\/]/)
      .pop()
      ?.replace(/[\u0000-\u001f\u007f]/g, "") ?? "";
  return base.trim().slice(0, 200) || "image";
}

export async function uploadMedia(actor: Actor, input: { bytes: Uint8Array; name: string }): Promise<MediaDTO> {
  if (!can(actor, "media.upload")) throw errors.forbidden();
  const processed = await processImage(input.bytes);
  const checksum = createHash("sha256").update(input.bytes).digest("hex");

  const existing = await Media().findOne({ ownerUserId: actor.userId, checksum, deletedAt: null }).lean<MediaDoc>();
  if (existing) return toDTO(existing);

  const id = new Types.ObjectId();
  const store = storage();
  const written: string[] = [];
  try {
    const variants = [];
    for (const v of processed.variants) {
      const key = `media/${id.toString()}/${v.width}.${v.format}`;
      await store.put(key, v.bytes, {
        contentType: `image/${v.format}`,
        cacheControl: "public, max-age=31536000, immutable",
      });
      written.push(key);
      variants.push({ width: v.width, height: v.height, key, size: v.bytes.byteLength, format: v.format });
    }
    const doc = await Media().create({
      _id: id,
      ownerUserId: actor.userId,
      originalName: cleanName(input.name),
      mime: processed.mime,
      size: input.bytes.byteLength,
      checksum,
      width: processed.width,
      height: processed.height,
      variants,
    });
    await recordAudit({
      actor,
      action: "media.uploaded",
      targetType: "media",
      targetId: id.toString(),
      meta: { size: input.bytes.byteLength, mime: processed.mime },
    });
    return toDTO(doc.toObject() as unknown as MediaDoc);
  } catch (err) {
    await Promise.allSettled(written.map((key) => store.delete(key)));
    throw err;
  }
}

/** The library the actor may browse: everything for `media.manage.any`, otherwise their own uploads. */
export async function listMedia(
  actor: Actor,
  input: ListMediaInput,
  options: { excludeIds?: string[] } = {},
): Promise<{ items: MediaDTO[]; nextBefore: string | null }> {
  if (!canSeeLibrary(actor)) throw errors.forbidden();
  const { q, before, limit } = listMediaSchema.parse(input);
  const filter: Record<string, unknown> = { deletedAt: null };
  if (!canManageAny(actor)) filter.ownerUserId = new Types.ObjectId(actor.userId);
  if (q) filter.$text = { $search: q };
  if (before) {
    const date = new Date(before);
    if (Number.isNaN(date.getTime())) throw errors.validation("Invalid cursor.");
    filter.createdAt = { $lt: date };
  }
  if (options.excludeIds?.length) filter._id = { $nin: options.excludeIds.map((id) => new Types.ObjectId(id)) };
  const rows = await Media()
    .find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1)
    .lean<MediaDoc[]>();
  const page = rows.slice(0, limit);
  return {
    items: page.map(toDTO),
    nextBefore: rows.length > limit ? (page.at(-1)?.createdAt.toISOString() ?? null) : null,
  };
}

async function loadManageable(actor: Actor, id: string): Promise<MediaDoc> {
  if (!Types.ObjectId.isValid(id)) throw errors.notFound("Image not found.");
  const doc = await Media().findOne({ _id: id, deletedAt: null }).lean<MediaDoc>();
  if (!doc) throw errors.notFound("Image not found.");
  const own = doc.ownerUserId.toString() === actor.userId && can(actor, "media.manage.own");
  if (!own && !canManageAny(actor)) throw errors.notFound("Image not found.");
  return doc;
}

export async function updateMedia(actor: Actor, input: unknown): Promise<MediaDTO> {
  const data = updateMediaSchema.parse(input);
  await loadManageable(actor, data.id);
  const tags = [...new Set(data.tags.map((t) => t.toLowerCase()))];
  const updated = await Media()
    .findOneAndUpdate(
      { _id: data.id, deletedAt: null },
      { $set: { alt: data.alt, caption: data.caption, title: data.title, credit: data.credit, tags } },
      { returnDocument: "after" },
    )
    .lean<MediaDoc>();
  if (!updated) throw errors.notFound("Image not found.");
  await recordAudit({ actor, action: "media.updated", targetType: "media", targetId: data.id });
  return toDTO(updated);
}

/**
 * Removes the image (the file bytes are deleted too). The caller must pass how many posts
 * still use it and whether the theme uses it as the logo: images in use are refused so no
 * published article or the site header loses a picture.
 */
export async function deleteMedia(actor: Actor, id: string, usedByPosts: number, usedAsLogo = false): Promise<void> {
  const doc = await loadManageable(actor, id);
  if (usedAsLogo) throw errors.conflict("The theme uses this image (as the logo or a homepage background). Choose another image in Theme first.");
  if (usedByPosts > 0) {
    throw errors.conflict(
      `This image is used in ${usedByPosts} post${usedByPosts === 1 ? "" : "s"}. Remove it there first.`,
    );
  }
  await Media().updateOne({ _id: id }, { $set: { deletedAt: new Date() } });
  const store = storage();
  await Promise.allSettled(doc.variants.map((v) => store.delete(v.key)));
  await recordAudit({ actor, action: "media.deleted", targetType: "media", targetId: id });
}

/** Ids that exist and are usable in a post. Used when a post is saved. */
export async function findUsableMediaIds(ids: string[]): Promise<Set<string>> {
  const valid = ids.filter((id) => Types.ObjectId.isValid(id));
  if (valid.length === 0) return new Set();
  const rows = await Media()
    .find({ _id: { $in: valid }, deletedAt: null }, { _id: 1 })
    .lean<{ _id: Types.ObjectId }[]>();
  return new Set(rows.map((r) => r._id.toString()));
}

export async function getMediaByIds(ids: string[]): Promise<Map<string, MediaDTO>> {
  const valid = ids.filter((id) => Types.ObjectId.isValid(id));
  if (valid.length === 0) return new Map();
  const rows = await Media()
    .find({ _id: { $in: valid }, deletedAt: null })
    .lean<MediaDoc[]>();
  return new Map(rows.map((r) => [r._id.toString(), toDTO(r)]));
}

/** Bytes of the variant nearest to `width` (the smallest at least that wide, else the largest). */
export async function readMediaVariant(
  id: string,
  width: number,
): Promise<{ bytes: Uint8Array; contentType: string } | null> {
  if (!Types.ObjectId.isValid(id)) return null;
  const doc = await Media().findOne({ _id: id, deletedAt: null }, { variants: 1 }).lean<Pick<MediaDoc, "variants">>();
  if (!doc || doc.variants.length === 0) return null;
  const sorted = [...doc.variants].sort((a, b) => a.width - b.width);
  const chosen = sorted.find((v) => v.width >= width) ?? sorted.at(-1);
  if (!chosen) return null;
  const bytes = await storage().get(chosen.key);
  return bytes ? { bytes, contentType: `image/${chosen.format}` } : null;
}
