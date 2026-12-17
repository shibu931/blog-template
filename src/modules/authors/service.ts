import "server-only";
import { Types, type ClientSession } from "mongoose";
import { slugify, uniqueSlug } from "@/lib/slug";
import { getUserById, linkAuthorProfile } from "@/modules/users";
import { recordAudit } from "@/modules/audit";
import { notifyUser } from "@/modules/notifications";
import { can, type Actor } from "@/modules/rbac";
import { withTransaction } from "@/server/db/transaction";
import { errors } from "@/server/errors";
import { Authors } from "./model";
import { adminAuthorSchema, authorProfileSchema, verifyAuthorSchema } from "./schemas";
import type { AuthorProfileDTO } from "./shared";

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

// ---------------------------------------------------------------------------------------
// Profiles (Phase 6)
// ---------------------------------------------------------------------------------------

type ProfileDoc = AuthorDoc & {
  bio?: string;
  expertise?: string[];
  socials?: Partial<AuthorProfileDTO["socials"]>;
  verified?: boolean;
  verifiedAt?: Date | null;
  followerCount?: number;
  status: "active" | "suspended";
  joinedAt: Date;
};

export function toProfileDTO(d: ProfileDoc): AuthorProfileDTO {
  return {
    id: d._id.toString(),
    userId: d.userId.toString(),
    slug: d.slug,
    displayName: d.displayName,
    bio: d.bio ?? "",
    expertise: d.expertise ?? [],
    socials: {
      website: d.socials?.website ?? "",
      twitter: d.socials?.twitter ?? "",
      github: d.socials?.github ?? "",
      linkedin: d.socials?.linkedin ?? "",
      mastodon: d.socials?.mastodon ?? "",
    },
    verified: !!d.verified,
    verifiedAt: d.verifiedAt ? d.verifiedAt.toISOString() : null,
    followerCount: d.followerCount ?? 0,
    status: d.status,
    joinedAt: d.joinedAt.toISOString(),
  };
}

function duplicateSlug(): never {
  throw errors.validation("That slug is taken.", { slug: ["Another author already uses this slug."] });
}

/** Distinct, trimmed, case-insensitively de-duplicated topics. */
function cleanExpertise(list: string[]): string[] {
  const seen = new Set<string>();
  return list.filter((t) => {
    const key = t.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** The caller's own author profile (created on first use for anyone who may write posts). */
export async function getOwnAuthorProfile(actor: Actor): Promise<AuthorProfileDTO | null> {
  if (!can(actor, "post.create")) {
    const existing = await Authors().findOne({ userId: actor.userId }).lean<ProfileDoc>();
    return existing ? toProfileDTO(existing) : null;
  }
  await ensureAuthorForUser(actor.userId);
  const doc = await Authors().findOne({ userId: actor.userId }).lean<ProfileDoc>();
  return doc ? toProfileDTO(doc) : null;
}

async function applyProfile(
  filter: Record<string, unknown>,
  data: ReturnType<typeof authorProfileSchema.parse>,
  actor: Actor,
  action: string,
): Promise<AuthorProfileDTO> {
  return withTransaction(async (session) => {
    const before = await Authors().findOne(filter).session(session).lean<ProfileDoc>();
    if (!before) throw errors.notFound("Author not found.");
    if (
      data.slug !== before.slug &&
      (await Authors()
        .exists({ slug: data.slug, _id: { $ne: before._id } })
        .session(session))
    ) {
      duplicateSlug();
    }
    const expertise = cleanExpertise(data.expertise);
    let after: ProfileDoc | null;
    try {
      after = await Authors().findOneAndUpdate(
        { _id: before._id },
        { $set: { displayName: data.displayName, slug: data.slug, bio: data.bio, expertise, socials: data.socials } },
        { returnDocument: "after", session, lean: true },
      );
    } catch (err) {
      if ((err as { code?: number }).code === 11000) duplicateSlug();
      throw err;
    }
    if (!after) throw errors.notFound("Author not found.");
    const changes: Record<string, [unknown, unknown]> = {};
    if (before.displayName !== after.displayName) changes.displayName = [before.displayName, after.displayName];
    if (before.slug !== after.slug) changes.slug = [before.slug, after.slug];
    if ((before.bio ?? "") !== after.bio) changes.bio = ["…", "…"];
    if (JSON.stringify(before.expertise ?? []) !== JSON.stringify(expertise))
      changes.expertise = [before.expertise ?? [], expertise];
    if (JSON.stringify(before.socials ?? {}) !== JSON.stringify(data.socials)) changes.socials = ["…", "…"];
    await recordAudit({ actor, action, targetType: "author", targetId: before._id.toString(), changes }, session);
    return toProfileDTO(after);
  });
}

/** Authors edit only their own profile; verification and status are not editable here. */
export async function updateOwnAuthorProfile(actor: Actor, input: unknown): Promise<AuthorProfileDTO> {
  if (!can(actor, "post.create")) throw errors.forbidden();
  const data = authorProfileSchema.parse(input);
  await ensureAuthorForUser(actor.userId);
  return applyProfile({ userId: new Types.ObjectId(actor.userId) }, data, actor, "author.profile_updated");
}

export async function updateAuthorAsAdmin(actor: Actor, input: unknown): Promise<AuthorProfileDTO> {
  if (!can(actor, "author.manage")) throw errors.forbidden();
  const { id, ...rest } = adminAuthorSchema.parse(input);
  return applyProfile({ _id: new Types.ObjectId(id) }, authorProfileSchema.parse(rest), actor, "author.updated");
}

export async function setAuthorVerified(actor: Actor, input: unknown): Promise<AuthorProfileDTO> {
  if (!can(actor, "author.verify")) throw errors.forbidden();
  const { id, verified } = verifyAuthorSchema.parse(input);
  return withTransaction(async (session) => {
    const before = await Authors().findById(id).session(session).lean<ProfileDoc>();
    if (!before) throw errors.notFound("Author not found.");
    if (!!before.verified === verified) return toProfileDTO(before);
    const after = await Authors().findOneAndUpdate(
      { _id: before._id },
      {
        $set: verified
          ? { verified: true, verifiedAt: new Date(), verifiedBy: new Types.ObjectId(actor.userId) }
          : { verified: false, verifiedAt: null, verifiedBy: null },
      },
      { returnDocument: "after", session, lean: true },
    );
    if (!after) throw errors.notFound("Author not found.");
    await recordAudit(
      {
        actor,
        action: verified ? "author.verified" : "author.unverified",
        targetType: "author",
        targetId: id,
        changes: { verified: [!verified, verified] },
      },
      session,
    );
    if (verified && before.userId.toString() !== actor.userId) {
      await notifyUser(
        before.userId.toString(),
        { type: "author.verified", title: "Your author profile is now verified.", link: "/account/author" },
        session,
      );
    }
    return toProfileDTO(after);
  });
}

/** Follower bookkeeping for the follows module (it never writes authors itself). */
export async function adjustFollowerCount(authorId: string, delta: 1 | -1, session?: ClientSession): Promise<void> {
  await Authors().updateOne(
    delta === -1 ? { _id: authorId, followerCount: { $gt: 0 } } : { _id: authorId },
    { $inc: { followerCount: delta } },
    { session },
  );
}

/** Active author by id, for follows and public lookups. */
export async function getActiveAuthor(id: string, session?: ClientSession): Promise<AuthorProfileDTO | null> {
  if (!Types.ObjectId.isValid(id)) return null;
  const doc = await Authors()
    .findOne({ _id: id, status: "active" })
    .session(session ?? null)
    .lean<ProfileDoc>();
  return doc ? toProfileDTO(doc) : null;
}

/** Author data safe to show readers: no user id, nothing about the account. */
export type PublicAuthorDTO = Omit<AuthorProfileDTO, "userId" | "status">;

function toPublicAuthor(d: ProfileDoc): PublicAuthorDTO {
  const { userId: _userId, status: _status, ...rest } = toProfileDTO(d);
  return rest;
}

export async function getPublicAuthorBySlug(slug: string): Promise<PublicAuthorDTO | null> {
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) return null;
  const doc = await Authors().findOne({ slug, status: "active" }).lean<ProfileDoc>();
  return doc ? toPublicAuthor(doc) : null;
}

/** Authors by id (active only), in the order given. */
export async function getPublicAuthorsByIds(ids: string[]): Promise<PublicAuthorDTO[]> {
  const valid = ids.filter((id) => Types.ObjectId.isValid(id));
  if (valid.length === 0) return [];
  const docs = await Authors()
    .find({ _id: { $in: valid }, status: "active" })
    .lean<ProfileDoc[]>();
  const byId = new Map(docs.map((d) => [d._id.toString(), d]));
  return valid.flatMap((id) => {
    const d = byId.get(id);
    return d ? [toPublicAuthor(d)] : [];
  });
}
