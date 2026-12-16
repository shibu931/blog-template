import "server-only";
import { Types, type ClientSession } from "mongoose";
import { slugify, uniqueSlug } from "@/lib/slug";
import { getUserById, linkAuthorProfile } from "@/modules/users";
import { errors } from "@/server/errors";
import { Authors } from "./model";

export interface AuthorSummary {
  id: string;
  userId: string;
  slug: string;
  displayName: string;
}

type AuthorDoc = { _id: Types.ObjectId; userId: Types.ObjectId; slug: string; displayName: string };

function toSummary(doc: AuthorDoc): AuthorSummary {
  return { id: doc._id.toString(), userId: doc.userId.toString(), slug: doc.slug, displayName: doc.displayName };
}

/**
 * The author profile of `userId`, created on first use (slug from the username, display
 * name from the user's name). Safe under concurrency: the unique userId index decides.
 */
export async function ensureAuthorForUser(userId: string, session?: ClientSession): Promise<AuthorSummary> {
  const existing = await Authors()
    .findOne({ userId })
    .session(session ?? null)
    .lean<AuthorDoc>();
  if (existing) return toSummary(existing);

  const user = await getUserById(userId);
  if (!user) throw errors.notFound("User not found.");
  const slug = await uniqueSlug(
    slugify(user.username),
    async (candidate) =>
      !!(await Authors()
        .exists({ slug: candidate })
        .session(session ?? null)),
  );
  try {
    const [created] = await Authors().create([{ userId: new Types.ObjectId(userId), slug, displayName: user.name }], {
      session,
    });
    await linkAuthorProfile(userId, created!._id.toString(), session);
    return toSummary(created!.toObject() as AuthorDoc);
  } catch (err) {
    // Lost a race with a concurrent first post: use the winner's profile.
    if ((err as { code?: number }).code === 11000 && !session) {
      const winner = await Authors().findOne({ userId }).lean<AuthorDoc>();
      if (winner) return toSummary(winner);
    }
    throw err;
  }
}

export async function getAuthorByUserId(userId: string): Promise<AuthorSummary | null> {
  const doc = await Authors().findOne({ userId }).lean<AuthorDoc>();
  return doc ? toSummary(doc) : null;
}

/** id → summary for labelling posts. Unknown ids are omitted. */
export async function getAuthorsByIds(ids: string[]): Promise<Map<string, AuthorSummary>> {
  const unique = [...new Set(ids)].filter((id) => Types.ObjectId.isValid(id));
  if (unique.length === 0) return new Map();
  const docs = await Authors()
    .find({ _id: { $in: unique } })
    .lean<AuthorDoc[]>();
  return new Map(docs.map((d) => [d._id.toString(), toSummary(d)]));
}

/** All authors, for filter menus (bounded: author counts are small). */
export async function listAuthorSummaries(limit = 500): Promise<AuthorSummary[]> {
  const docs = await Authors().find().sort({ displayName: 1 }).limit(limit).lean<AuthorDoc[]>();
  return docs.map(toSummary);
}
