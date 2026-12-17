import "server-only";
import { Types, type ClientSession } from "mongoose";
import { escapeRegExp } from "@/lib/search-params";
import { slugify } from "@/lib/slug";
import { recordAudit } from "@/modules/audit";
import { can, type Actor } from "@/modules/rbac";
import { cursorPaginate, type CursorPage, type SortDirection } from "@/server/db/pagination";
import { withTransaction } from "@/server/db/transaction";
import { errors, isAppError } from "@/server/errors";
import { Tags } from "./model";
import { tagFieldsSchema, updateTagSchema, type TagDTO } from "./schemas";

type TagDoc = {
  _id: Types.ObjectId;
  name: string;
  slug: string;
  description: string;
  postCount: number;
  createdAt: Date;
  nameKey: string;
};

function toDTO(doc: TagDoc): TagDTO {
  return {
    id: doc._id.toString(),
    name: doc.name,
    slug: doc.slug,
    description: doc.description ?? "",
    postCount: doc.postCount ?? 0,
    createdAt: doc.createdAt.toISOString(),
  };
}

function requireManage(actor: Actor): void {
  if (!can(actor, "tag.manage")) throw errors.forbidden();
}

/** Which unique index a duplicate-key error hit (shape differs inside transactions). */
function duplicateField(err: unknown): string | null {
  const e = err as {
    keyPattern?: object;
    keyValue?: object;
    errorResponse?: { keyPattern?: object };
    message?: string;
  };
  const pattern = e.keyPattern ?? e.errorResponse?.keyPattern ?? e.keyValue;
  if (pattern) return Object.keys(pattern)[0] ?? null;
  return /index: (\w+)_1/.exec(e.message ?? "")?.[1] ?? null;
}

function duplicateName(): never {
  throw errors.validation("Check the highlighted fields.", { name: ["This tag already exists."] });
}

function duplicate(err: unknown): never {
  if (duplicateField(err) === "nameKey") duplicateName();
  throw errors.validation("Check the highlighted fields.", { slug: ["Another tag uses this slug."] });
}

const isDuplicate = (err: unknown) => (err as { code?: number })?.code === 11000;

export async function createTag(actor: Actor, input: unknown): Promise<TagDTO> {
  requireManage(actor);
  const data = tagFieldsSchema.parse(input);
  const slug = data.slug ?? slugify(data.name);
  if (!slug) throw errors.validation("Check the highlighted fields.", { slug: ["Enter a slug."] });
  try {
    return await withTransaction(async (session) => {
      // Name first: when both collide, "this tag already exists" is the useful message.
      if (await Tags().exists({ nameKey: data.name.toLowerCase() }).session(session)) duplicateName();
      const [doc] = await Tags().create(
        [{ name: data.name, nameKey: data.name.toLowerCase(), slug, description: data.description }],
        { session },
      );
      await recordAudit({ actor, action: "tag.created", targetType: "tag", targetId: doc!._id.toString() }, session);
      return toDTO(doc!.toObject() as TagDoc);
    });
  } catch (err) {
    if (isDuplicate(err)) duplicate(err);
    throw err;
  }
}

export async function updateTag(actor: Actor, input: unknown): Promise<TagDTO> {
  requireManage(actor);
  const data = updateTagSchema.parse(input);
  try {
    return await withTransaction(async (session) => {
      const before = await Tags().findById(data.id).session(session).lean<TagDoc>();
      if (!before) throw errors.notFound("Tag not found.");
      if (
        await Tags()
          .exists({ _id: { $ne: before._id }, nameKey: data.name.toLowerCase() })
          .session(session)
      ) {
        duplicateName();
      }
      const slug = data.slug ?? before.slug;
      const doc = await Tags()
        .findByIdAndUpdate(
          data.id,
          { $set: { name: data.name, nameKey: data.name.toLowerCase(), slug, description: data.description } },
          { returnDocument: "after", session },
        )
        .lean<TagDoc>();
      const changes: Record<string, [unknown, unknown]> = {};
      if (before.name !== data.name) changes.name = [before.name, data.name];
      if (before.slug !== slug) changes.slug = [before.slug, slug];
      await recordAudit({ actor, action: "tag.updated", targetType: "tag", targetId: data.id, changes }, session);
      return toDTO(doc!);
    });
  } catch (err) {
    if (isDuplicate(err)) duplicate(err);
    throw err;
  }
}

/** Deletes a tag. The caller removes it from posts first, in the same transaction. */
export async function deleteTag(actor: Actor, id: string, session: ClientSession): Promise<void> {
  requireManage(actor);
  if (!Types.ObjectId.isValid(id)) throw errors.notFound("Tag not found.");
  const doc = await Tags().findOneAndDelete({ _id: id }, { session }).lean<TagDoc>();
  if (!doc) throw errors.notFound("Tag not found.");
  await recordAudit(
    { actor, action: "tag.deleted", targetType: "tag", targetId: id, meta: { name: doc.name } },
    session,
  );
}

export const TAG_SORT_FIELDS = ["createdAt", "postCount"] as const;

export async function listTags(
  actor: Actor,
  query: { q?: string; sort: (typeof TAG_SORT_FIELDS)[number]; dir: SortDirection; after?: string; before?: string },
): Promise<CursorPage<TagDTO>> {
  requireManage(actor);
  const filter: Record<string, unknown> = {};
  if (query.q) filter.nameKey = { $regex: `^${escapeRegExp(query.q.toLowerCase())}` };
  const page = await cursorPaginate<TagDoc & Record<string, unknown>>(Tags(), filter, {
    sortField: query.sort,
    sortDir: query.dir,
    limit: 50,
    after: query.after,
    before: query.before,
  });
  return { ...page, items: page.items.map(toDTO) };
}

/** Tag picker search for anyone who can write posts (names only). */
export async function searchTags(q: string, limit = 20): Promise<{ id: string; name: string }[]> {
  const filter = q ? { nameKey: { $regex: `^${escapeRegExp(q.trim().toLowerCase())}` } } : {};
  const docs = await Tags().find(filter, { name: 1 }).sort({ postCount: -1, _id: -1 }).limit(limit).lean<TagDoc[]>();
  return docs.map((d) => ({ id: d._id.toString(), name: d.name }));
}

export async function getTagsByIds(ids: string[], session?: ClientSession): Promise<Map<string, TagDTO>> {
  const unique = [...new Set(ids)].filter((id) => Types.ObjectId.isValid(id));
  if (unique.length === 0) return new Map();
  const docs = await Tags()
    .find({ _id: { $in: unique } })
    .session(session ?? null)
    .lean<TagDoc[]>();
  return new Map(docs.map((d) => [d._id.toString(), toDTO(d)]));
}

/**
 * Finds tags by name, case-insensitively, and creates the missing ones (needs `tag.manage`).
 * Returns the tag ids in the order given, without duplicates; names it may not create are
 * listed in `skipped`.
 */
export async function findOrCreateTagsByName(
  actor: Actor,
  names: string[],
): Promise<{ ids: string[]; created: string[]; skipped: string[] }> {
  // First spelling wins among names that differ only in case.
  const firstByKey = new Map<string, string>();
  for (const n of names.map((x) => x.trim()).filter(Boolean))
    if (!firstByKey.has(n.toLowerCase())) firstByKey.set(n.toLowerCase(), n);
  const wanted = [...firstByKey.values()];
  if (wanted.length === 0) return { ids: [], created: [], skipped: [] };
  const lookup = async () =>
    new Map(
      (
        await Tags()
          .find({ nameKey: { $in: wanted.map((n) => n.toLowerCase()) } }, { nameKey: 1 })
          .lean<Pick<TagDoc, "_id" | "nameKey">[]>()
      ).map((d) => [d.nameKey, d._id.toString()]),
    );
  const found = await lookup();
  const created: string[] = [];
  const skipped: string[] = [];
  const mayCreate = can(actor, "tag.manage");
  for (const name of wanted) {
    if (found.has(name.toLowerCase())) continue;
    if (!mayCreate || !tagFieldsSchema.shape.name.safeParse(name).success) {
      skipped.push(name);
      continue;
    }
    try {
      const tag = await createTag(actor, { name });
      found.set(name.toLowerCase(), tag.id);
      created.push(tag.name);
    } catch (err) {
      // Created concurrently, or its slug is taken by another tag: use what exists, else skip.
      const again = await lookup();
      const id = again.get(name.toLowerCase());
      if (id) found.set(name.toLowerCase(), id);
      else if (isAppError(err) && err.code === "VALIDATION") skipped.push(name);
      else throw err;
    }
  }
  const ids = wanted.flatMap((n) => {
    const id = found.get(n.toLowerCase());
    return id ? [id] : [];
  });
  return { ids, created, skipped };
}

export async function setTagPostCounts(counts: Map<string, number>, session?: ClientSession): Promise<void> {
  if (counts.size === 0) return;
  await Tags().bulkWrite(
    [...counts].map(([id, n]) => ({
      updateOne: { filter: { _id: new Types.ObjectId(id) }, update: { $set: { postCount: n } } },
    })),
    { session },
  );
}

export async function getTagBySlug(slug: string): Promise<TagDTO | null> {
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) return null;
  const doc = await Tags().findOne({ slug }).lean<TagDoc>();
  return doc ? toDTO(doc) : null;
}
