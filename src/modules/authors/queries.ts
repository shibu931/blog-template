import "server-only";
import { Types } from "mongoose";
import { escapeRegExp } from "@/lib/search-params";
import { can, type Actor } from "@/modules/rbac";
import { cursorPaginate, type CursorPage, type SortDirection } from "@/server/db/pagination";
import { errors } from "@/server/errors";
import { Authors } from "./model";
import type { AuthorSortField } from "./schemas";
import { toProfileDTO } from "./service";
import type { AuthorProfileDTO } from "./shared";

export interface AuthorListQuery {
  q?: string;
  verified?: boolean;
  sort: AuthorSortField;
  dir: SortDirection;
  after?: string;
  before?: string;
  limit?: number;
}

/** Admin author list. Needs `author.manage`; the check is here so pages cannot skip it. */
export async function listAuthorsForAdmin(actor: Actor, query: AuthorListQuery): Promise<CursorPage<AuthorProfileDTO>> {
  if (!can(actor, "author.manage")) throw errors.forbidden();
  const filter: Record<string, unknown> = {};
  if (query.verified !== undefined) filter.verified = query.verified;
  if (query.q) {
    filter.$or = [
      { displayName: { $regex: escapeRegExp(query.q), $options: "i" } },
      { slug: { $regex: `^${escapeRegExp(query.q.toLowerCase())}` } },
    ];
  }
  const page = await cursorPaginate<Parameters<typeof toProfileDTO>[0] & Record<string, unknown>>(Authors(), filter, {
    sortField: query.sort,
    sortDir: query.dir,
    limit: query.limit ?? 25,
    after: query.after,
    before: query.before,
  });
  return { ...page, items: page.items.map(toProfileDTO) };
}

export async function getAuthorForAdmin(actor: Actor, id: string): Promise<AuthorProfileDTO> {
  if (!can(actor, "author.manage")) throw errors.forbidden();
  if (!Types.ObjectId.isValid(id)) throw errors.notFound("Author not found.");
  const doc = await Authors().findById(id).lean<Parameters<typeof toProfileDTO>[0]>();
  if (!doc) throw errors.notFound("Author not found.");
  return toProfileDTO(doc);
}
