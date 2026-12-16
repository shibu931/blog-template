import "server-only";
import { Types } from "mongoose";
import { z } from "zod";

/**
 * Keyset ("cursor") pagination for admin tables.
 *
 * Pages are addressed by an opaque cursor that encodes the sort value and `_id` of the
 * row at the page edge, so page N costs the same as page 1 (no `skip`) and rows inserted
 * while browsing do not shift pages. Sorting is always `(field, _id)` so ties are stable.
 *
 * Only sort on fields that are always present (never null): a null sort value cannot be
 * compared with `$lt`/`$gt`. Each sortable field needs a `{ field: ±1, _id: ±1 }`-compatible
 * index for large collections.
 */

export type SortDirection = "asc" | "desc";

export interface CursorPageRequest {
  sortField: string;
  sortDir: SortDirection;
  limit: number;
  /** Rows after this cursor (next page). */
  after?: string | null;
  /** Rows before this cursor (previous page). Ignored when `after` is set. */
  before?: string | null;
}

export interface CursorPage<T> {
  items: T[];
  /** Cursor for the following page, or null on the last page. */
  nextCursor: string | null;
  /** Cursor for the preceding page, or null on the first page. */
  prevCursor: string | null;
}

type CursorValue = string | number | Date;

const cursorSchema = z.object({
  f: z.string().max(64),
  t: z.enum(["s", "n", "d"]),
  v: z.union([z.string().max(512), z.number()]),
  id: z.string().regex(/^[a-f0-9]{24}$/),
});

export function encodeCursor(field: string, value: CursorValue, id: string): string {
  const payload =
    value instanceof Date
      ? { f: field, t: "d", v: value.toISOString(), id }
      : typeof value === "number"
        ? { f: field, t: "n", v: value, id }
        : { f: field, t: "s", v: value, id };
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

/**
 * Decodes a cursor for `field`. Returns null for anything malformed, tampered or issued
 * for a different sort field: callers then show the first page instead of erroring.
 */
export function decodeCursor(cursor: string, field: string): { value: CursorValue; id: Types.ObjectId } | null {
  if (cursor.length > 1024) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  const parsed = cursorSchema.safeParse(raw);
  if (!parsed.success || parsed.data.f !== field) return null;
  const { t, v, id } = parsed.data;
  let value: CursorValue;
  if (t === "d") {
    if (typeof v !== "string") return null;
    value = new Date(v);
    if (Number.isNaN(value.getTime())) return null;
  } else if (t === "n") {
    if (typeof v !== "number" || !Number.isFinite(v)) return null;
    value = v;
  } else {
    if (typeof v !== "string") return null;
    value = v;
  }
  return { value, id: new Types.ObjectId(id) };
}

type Doc = { _id: Types.ObjectId } & Record<string, unknown>;

/** The slice of a Mongoose model this helper uses (any model satisfies it). */
interface FindableModel {
  find(
    filter: Record<string, unknown>,
    projection?: Record<string, 0 | 1>,
  ): { sort(sort: Record<string, 1 | -1>): { limit(n: number): { lean(): PromiseLike<unknown> } } };
}

function edgeCursor(doc: Doc, field: string): string {
  const value = doc[field];
  if (!(value instanceof Date) && typeof value !== "string" && typeof value !== "number") {
    throw new Error(`cursorPaginate: sort field "${field}" must be a non-null date, string or number.`);
  }
  return encodeCursor(field, value, doc._id.toString());
}

/**
 * Runs one keyset-paginated query. `filter` must already be built from validated primitives.
 * Returns lean documents; map them to DTOs in the caller.
 */
export async function cursorPaginate<TDoc extends Doc>(
  model: FindableModel,
  filter: Record<string, unknown>,
  req: CursorPageRequest,
  projection?: Record<string, 0 | 1>,
): Promise<CursorPage<TDoc>> {
  const { sortField, limit } = req;
  const backwards = !req.after && !!req.before;
  const cursor = req.after
    ? decodeCursor(req.after, sortField)
    : req.before
      ? decodeCursor(req.before, sortField)
      : null;

  // Walking backwards = querying with the opposite direction, then reversing the rows.
  const ascending = (req.sortDir === "asc") !== (backwards && cursor !== null);
  const cmp = ascending ? "$gt" : "$lt";
  const order = ascending ? 1 : -1;

  const conditions: Record<string, unknown>[] = [filter];
  if (cursor) {
    conditions.push({
      $or: [{ [sortField]: { [cmp]: cursor.value } }, { [sortField]: cursor.value, _id: { [cmp]: cursor.id } }],
    });
  }

  const rows = (await model
    .find({ $and: conditions }, projection)
    .sort({ [sortField]: order, _id: order })
    .limit(limit + 1)
    .lean()) as unknown as TDoc[];

  const hasMore = rows.length > limit;
  const items = rows.slice(0, limit);
  const goingBack = backwards && cursor !== null;
  if (goingBack) items.reverse();

  const first = items[0];
  const last = items.at(-1);
  let nextCursor: string | null = null;
  let prevCursor: string | null = null;
  if (goingBack) {
    // We came from the page after this one, so it exists.
    nextCursor = last ? edgeCursor(last, sortField) : null;
    prevCursor = hasMore && first ? edgeCursor(first, sortField) : null;
  } else {
    nextCursor = hasMore && last ? edgeCursor(last, sortField) : null;
    prevCursor = cursor && first ? edgeCursor(first, sortField) : null;
  }
  return { items, nextCursor, prevCursor };
}
