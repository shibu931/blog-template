import "server-only";
import { Types, type ClientSession } from "mongoose";
import { slugify } from "@/lib/slug";
import { recordAudit } from "@/modules/audit";
import { can, type Actor } from "@/modules/rbac";
import { withTransaction } from "@/server/db/transaction";
import { errors } from "@/server/errors";
import { Categories } from "./model";
import {
  createCategorySchema,
  MAX_CATEGORY_DEPTH,
  moveCategorySchema,
  reorderCategorySchema,
  updateCategorySchema,
  type CategoryNodeDTO,
} from "./schemas";

type Ancestor = { _id: Types.ObjectId; slug: string; name: string };
type CategoryDoc = {
  _id: Types.ObjectId;
  name: string;
  slug: string;
  description: string;
  parentId: Types.ObjectId | null;
  ancestors: Ancestor[];
  path: string;
  depth: number;
  order: number;
  visibility: "public" | "hidden";
  seo: { title: string; description: string };
  postCount: number;
};

function requireManage(actor: Actor): void {
  if (!can(actor, "category.manage")) throw errors.forbidden();
}

const slugTaken = () =>
  errors.validation("Check the highlighted fields.", { slug: ["A sibling category already uses this slug."] });

function isDuplicate(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: number }).code === 11000;
}

function pathOf(ancestors: Ancestor[], slug: string): string {
  return [...ancestors.map((a) => a.slug), slug].join("/");
}

async function load(id: string, session?: ClientSession): Promise<CategoryDoc> {
  if (!Types.ObjectId.isValid(id)) throw errors.notFound("Category not found.");
  const doc = await Categories()
    .findById(id)
    .session(session ?? null)
    .lean<CategoryDoc>();
  if (!doc) throw errors.notFound("Category not found.");
  return doc;
}

async function descendantsOf(id: Types.ObjectId, session?: ClientSession): Promise<CategoryDoc[]> {
  return Categories()
    .find({ "ancestors._id": id })
    .session(session ?? null)
    .lean<CategoryDoc[]>();
}

/**
 * Rewrites `ancestors`/`path`/`depth` of every descendant of `self` after `self` changed
 * (rename, new slug, or move). Runs inside the caller's transaction.
 */
async function rewriteDescendants(self: CategoryDoc, session: ClientSession): Promise<void> {
  const descendants = await descendantsOf(self._id, session);
  const selfChain: Ancestor[] = [...self.ancestors, { _id: self._id, slug: self.slug, name: self.name }];
  for (const d of descendants) {
    const index = d.ancestors.findIndex((a) => a._id.equals(self._id));
    const ancestors = [...selfChain, ...d.ancestors.slice(index + 1)];
    await Categories().updateOne(
      { _id: d._id },
      { $set: { ancestors, path: pathOf(ancestors, d.slug), depth: ancestors.length } },
      { session },
    );
  }
}

/** Height of the subtree below `doc` (0 for a leaf). */
async function subtreeHeight(doc: CategoryDoc, session?: ClientSession): Promise<number> {
  const descendants = await descendantsOf(doc._id, session);
  return descendants.reduce((max, d) => Math.max(max, d.depth - doc.depth), 0);
}

export async function createCategory(actor: Actor, input: unknown): Promise<CategoryNodeDTO> {
  requireManage(actor);
  const data = createCategorySchema.parse(input);
  const slug = data.slug ?? slugify(data.name);
  if (!slug) throw errors.validation("Check the highlighted fields.", { slug: ["Enter a slug."] });

  try {
    const created = await withTransaction(async (session) => {
      const parent = data.parentId ? await load(data.parentId, session) : null;
      const ancestors: Ancestor[] = parent
        ? [...parent.ancestors, { _id: parent._id, slug: parent.slug, name: parent.name }]
        : [];
      if (ancestors.length >= MAX_CATEGORY_DEPTH) {
        throw errors.unprocessable(`Categories can be nested at most ${MAX_CATEGORY_DEPTH} levels deep.`);
      }
      const last = await Categories()
        .findOne({ parentId: parent?._id ?? null })
        .sort({ order: -1 })
        .session(session)
        .lean<CategoryDoc>();
      const [doc] = await Categories().create(
        [
          {
            name: data.name,
            slug,
            description: data.description,
            parentId: parent?._id ?? null,
            ancestors,
            path: pathOf(ancestors, slug),
            depth: ancestors.length,
            order: (last?.order ?? -1) + 1,
            visibility: data.visibility,
            seo: { title: data.seoTitle, description: data.seoDescription },
          },
        ],
        { session },
      );
      await recordAudit(
        {
          actor,
          action: "category.created",
          targetType: "category",
          targetId: doc!._id.toString(),
          meta: { path: doc!.path },
        },
        session,
      );
      return doc!.toObject() as CategoryDoc;
    });
    return toNode(created);
  } catch (err) {
    if (isDuplicate(err)) throw slugTaken();
    throw err;
  }
}

export async function updateCategory(actor: Actor, input: unknown): Promise<CategoryNodeDTO> {
  requireManage(actor);
  const data = updateCategorySchema.parse(input);
  try {
    const updated = await withTransaction(async (session) => {
      const before = await load(data.id, session);
      const slug = data.slug ?? before.slug;
      const next: CategoryDoc = {
        ...before,
        name: data.name,
        slug,
        description: data.description,
        visibility: data.visibility,
        seo: { title: data.seoTitle, description: data.seoDescription },
        path: pathOf(before.ancestors, slug),
      };
      await Categories().updateOne(
        { _id: before._id },
        {
          $set: {
            name: next.name,
            slug: next.slug,
            description: next.description,
            visibility: next.visibility,
            seo: next.seo,
            path: next.path,
          },
        },
        { session },
      );
      if (before.slug !== next.slug || before.name !== next.name) await rewriteDescendants(next, session);
      const changes: Record<string, [unknown, unknown]> = {};
      for (const key of ["name", "slug", "visibility"] as const) {
        if (before[key] !== next[key]) changes[key] = [before[key], next[key]];
      }
      await recordAudit(
        { actor, action: "category.updated", targetType: "category", targetId: data.id, changes },
        session,
      );
      return next;
    });
    return toNode(updated);
  } catch (err) {
    if (isDuplicate(err)) throw slugTaken();
    throw err;
  }
}

/** Moves a category (and its subtree) under a new parent, or to the root (`parentId: null`). */
export async function moveCategory(actor: Actor, input: unknown): Promise<CategoryNodeDTO> {
  requireManage(actor);
  const data = moveCategorySchema.parse(input);
  try {
    const moved = await withTransaction(async (session) => {
      const self = await load(data.id, session);
      if ((self.parentId?.toString() ?? null) === data.parentId) return self;

      const parent = data.parentId ? await load(data.parentId, session) : null;
      if (parent) {
        // Prevent cycles: the new parent may not be the category itself or one of its descendants.
        if (parent._id.equals(self._id) || parent.ancestors.some((a) => a._id.equals(self._id))) {
          throw errors.unprocessable("A category cannot be moved inside itself or one of its subcategories.");
        }
      }
      const ancestors: Ancestor[] = parent
        ? [...parent.ancestors, { _id: parent._id, slug: parent.slug, name: parent.name }]
        : [];
      if (ancestors.length + (await subtreeHeight(self, session)) >= MAX_CATEGORY_DEPTH) {
        throw errors.unprocessable(`Categories can be nested at most ${MAX_CATEGORY_DEPTH} levels deep.`);
      }
      const last = await Categories()
        .findOne({ parentId: parent?._id ?? null })
        .sort({ order: -1 })
        .session(session)
        .lean<CategoryDoc>();
      const next: CategoryDoc = {
        ...self,
        parentId: parent?._id ?? null,
        ancestors,
        path: pathOf(ancestors, self.slug),
        depth: ancestors.length,
        order: (last?.order ?? -1) + 1,
      };
      await Categories().updateOne(
        { _id: self._id },
        { $set: { parentId: next.parentId, ancestors, path: next.path, depth: next.depth, order: next.order } },
        { session },
      );
      await rewriteDescendants(next, session);
      await recordAudit(
        {
          actor,
          action: "category.moved",
          targetType: "category",
          targetId: data.id,
          changes: { path: [self.path, next.path] },
        },
        session,
      );
      return next;
    });
    return toNode(moved);
  } catch (err) {
    if (isDuplicate(err)) throw slugTaken();
    throw err;
  }
}

/** Swaps a category with its previous/next sibling. No-op at either end. */
export async function reorderCategory(actor: Actor, input: unknown): Promise<void> {
  requireManage(actor);
  const { id, direction } = reorderCategorySchema.parse(input);
  await withTransaction(async (session) => {
    const self = await load(id, session);
    const neighbour = await Categories()
      .findOne({ parentId: self.parentId, order: direction === "up" ? { $lt: self.order } : { $gt: self.order } })
      .sort({ order: direction === "up" ? -1 : 1 })
      .session(session)
      .lean<CategoryDoc>();
    if (!neighbour) return;
    await Categories().updateOne({ _id: self._id }, { $set: { order: neighbour.order } }, { session });
    await Categories().updateOne({ _id: neighbour._id }, { $set: { order: self.order } }, { session });
  });
}

/**
 * Deletes a category that has no subcategories. Posts must already have been moved away
 * (the caller passes the remaining post count, from the posts module, inside the same
 * transaction).
 */
export async function deleteCategory(
  actor: Actor,
  id: string,
  remainingPosts: number,
  session: ClientSession,
): Promise<void> {
  requireManage(actor);
  const self = await load(id, session);
  if (await Categories().exists({ parentId: self._id }).session(session)) {
    throw errors.unprocessable("Move or delete its subcategories first.");
  }
  if (remainingPosts > 0) throw errors.unprocessable("Choose a category to move its posts to.");
  await Categories().deleteOne({ _id: self._id }, { session });
  await recordAudit(
    { actor, action: "category.deleted", targetType: "category", targetId: id, meta: { path: self.path } },
    session,
  );
}

// ---------------------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------------------

function toNode(doc: CategoryDoc): CategoryNodeDTO {
  return {
    id: doc._id.toString(),
    name: doc.name,
    slug: doc.slug,
    path: doc.path,
    depth: doc.depth,
    order: doc.order,
    parentId: doc.parentId?.toString() ?? null,
    visibility: doc.visibility,
    description: doc.description,
    seoTitle: doc.seo?.title ?? "",
    seoDescription: doc.seo?.description ?? "",
    postCount: doc.postCount ?? 0,
    breadcrumb: [...doc.ancestors.map((a) => a.name), doc.name],
    children: [],
  };
}

/** The whole tree, siblings ordered. Category counts are small (hundreds at most). */
export async function getCategoryTree(): Promise<CategoryNodeDTO[]> {
  const docs = await Categories().find().sort({ depth: 1, order: 1 }).lean<CategoryDoc[]>();
  const nodes = new Map(docs.map((d) => [d._id.toString(), toNode(d)]));
  const roots: CategoryNodeDTO[] = [];
  for (const node of nodes.values()) {
    const parent = node.parentId ? nodes.get(node.parentId) : undefined;
    if (parent) parent.children.push(node);
    else roots.push(node);
  }
  return roots;
}

/** Depth-first flattening for selects ("Technology › AI"). */
export function flattenTree(tree: CategoryNodeDTO[]): CategoryNodeDTO[] {
  const out: CategoryNodeDTO[] = [];
  const walk = (nodes: CategoryNodeDTO[]) => {
    for (const n of nodes) {
      out.push(n);
      walk(n.children);
    }
  };
  walk(tree);
  return out;
}

export async function getCategoriesByIds(ids: string[]): Promise<Map<string, CategoryNodeDTO>> {
  const unique = [...new Set(ids)].filter((id) => Types.ObjectId.isValid(id));
  if (unique.length === 0) return new Map();
  const docs = await Categories()
    .find({ _id: { $in: unique } })
    .lean<CategoryDoc[]>();
  return new Map(docs.map((d) => [d._id.toString(), toNode(d)]));
}

export async function categoryExists(id: string, session?: ClientSession): Promise<boolean> {
  return (
    Types.ObjectId.isValid(id) &&
    !!(await Categories()
      .exists({ _id: id })
      .session(session ?? null))
  );
}

/** The category and all its descendants, for "in this category" filters. */
export async function categorySubtreeIds(id: string): Promise<Types.ObjectId[]> {
  if (!Types.ObjectId.isValid(id)) return [];
  const oid = new Types.ObjectId(id);
  const docs = await Categories()
    .find({ $or: [{ _id: oid }, { "ancestors._id": oid }] }, { _id: 1 })
    .lean<{ _id: Types.ObjectId }[]>();
  return docs.map((d) => d._id);
}

export async function getCategoryByPath(path: string): Promise<CategoryNodeDTO | null> {
  const doc = await Categories().findOne({ path }).lean<CategoryDoc>();
  return doc ? toNode(doc) : null;
}

/** Writes post counts computed by the posts module. */
export async function setCategoryPostCounts(counts: Map<string, number>, session?: ClientSession): Promise<void> {
  if (counts.size === 0) return;
  await Categories().bulkWrite(
    [...counts].map(([id, n]) => ({
      updateOne: { filter: { _id: new Types.ObjectId(id) }, update: { $set: { postCount: n } } },
    })),
    { session },
  );
}
