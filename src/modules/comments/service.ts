import "server-only";
import { Types } from "mongoose";
import { recordAudit } from "@/modules/audit";
import { recordServerEvent } from "@/modules/analytics";
import { recordCommentScreen, screenComment, type CommentScreen } from "@/modules/moderation";
import { notifyUser } from "@/modules/notifications";
import { getPublicPostRefs } from "@/modules/posts";
import { can, type Actor } from "@/modules/rbac";
import { getSettings } from "@/modules/settings";
import { getDisplayNames, Users } from "@/modules/users";
import { logger } from "@/server/log/logger";
import { errors } from "@/server/errors";
import { Comments } from "./model";
import {
  createCommentSchema,
  EDIT_WINDOW_MS,
  editCommentSchema,
  listCommentsSchema,
  MAX_COMMENT_DEPTH,
  moderateCommentSchema,
  moderationQueueSchema,
  type CommentStatus,
  type ModerationCommentDTO,
  type OwnCommentDTO,
  type PublicCommentDTO,
} from "./shared";

type CommentDoc = {
  _id: Types.ObjectId;
  postId: Types.ObjectId;
  authorUserId: Types.ObjectId;
  parentId: Types.ObjectId | null;
  rootId: Types.ObjectId | null;
  depth: number;
  body: string;
  status: CommentStatus;
  holdReason: string;
  editedAt: Date | null;
  deletedAt: Date | null;
  createdAt: Date;
};

const oid = (id: string) => new Types.ObjectId(id);
const LINK = /https?:\/\/|www\./gi;

/** Whether this comment can go live straight away, and if not, why it is held. */
async function decideStatus(
  actor: Actor,
  postId: string,
  body: string,
  isOwnPost: boolean,
): Promise<{ status: "published" | "pending"; holdReason: string; screen?: CommentScreen }> {
  if (can(actor, "comment.moderate")) return { status: "published", holdReason: "" };
  const screen = await screenAuthorComment(actor, body);
  if (screen.hold) return { status: "pending", holdReason: screen.reason, screen };
  const settings = await getSettings("comments");
  const links = body.match(LINK)?.length ?? 0;
  if (links > settings.maxLinks)
    return { status: "pending", holdReason: `More than ${settings.maxLinks} links`, screen };
  if (isOwnPost && can(actor, "comment.reply.ownPosts")) return { status: "published", holdReason: "", screen };
  if (settings.moderation === "all") return { status: "pending", holdReason: "All comments are reviewed", screen };
  if (settings.moderation === "first") {
    const trusted = await Comments().exists({ authorUserId: actor.userId, status: "published" });
    if (!trusted) return { status: "pending", holdReason: "First comment", screen };
  }
  return { status: "published", holdReason: "", screen };
}

/** Cheap abuse checks from this author's recent comments (see the moderation module). */
async function screenAuthorComment(actor: Actor, body: string): Promise<CommentScreen> {
  const now = Date.now();
  const [user, recentSubmissions, recentRejected, sameTextElsewhere] = await Promise.all([
    Users().findById(actor.userId).select("createdAt").lean<{ createdAt: Date }>(),
    Comments().countDocuments({ authorUserId: actor.userId, createdAt: { $gte: new Date(now - 3_600_000) } }),
    Comments().countDocuments({
      authorUserId: actor.userId,
      status: { $in: ["rejected", "spam"] },
      createdAt: { $gte: new Date(now - 30 * 86_400_000) },
    }),
    Comments().countDocuments({ body, createdAt: { $gte: new Date(now - 7 * 86_400_000) }, deletedAt: null }),
  ]);
  return screenComment(body, {
    recentSubmissions,
    recentRejected,
    accountAgeDays: user ? (now - user.createdAt.getTime()) / 86_400_000 : null,
    sameTextElsewhere,
  });
}

export async function createComment(actor: Actor, input: unknown): Promise<{ id: string; status: CommentStatus }> {
  const data = createCommentSchema.parse(input);
  if (!can(actor, "comment.create")) throw errors.forbidden();
  const settings = await getSettings("comments");
  if (!settings.enabled) throw errors.unprocessable("Comments are turned off.");

  const post = (await getPublicPostRefs([data.postId])).get(data.postId);
  if (!post) throw errors.notFound("Post not found.");

  let depth = 0;
  let rootId: Types.ObjectId | null = null;
  let parent: CommentDoc | null = null;
  if (data.parentId) {
    parent = await Comments().findOne({ _id: data.parentId, deletedAt: null }).lean<CommentDoc>();
    if (!parent || parent.postId.toString() !== data.postId || parent.status !== "published") {
      throw errors.notFound("The comment you are replying to is no longer available.");
    }
    depth = parent.depth + 1;
    if (depth > MAX_COMMENT_DEPTH) throw errors.unprocessable("Replies can only go three levels deep.");
    rootId = parent.rootId ?? parent._id;
  }

  // The same words from the same person under the same comment are one comment (double submit, retry).
  const duplicate = await Comments()
    .findOne({
      authorUserId: actor.userId,
      postId: data.postId,
      parentId: data.parentId,
      body: data.body,
      deletedAt: null,
      createdAt: { $gte: new Date(Date.now() - 24 * 3_600_000) },
    })
    .lean<CommentDoc>();
  if (duplicate) return { id: duplicate._id.toString(), status: duplicate.status };

  const decision = await decideStatus(actor, data.postId, data.body, post.ownerUserId === actor.userId);
  const created = await Comments().create({
    postId: data.postId,
    authorUserId: actor.userId,
    parentId: data.parentId,
    rootId,
    depth,
    body: data.body,
    status: decision.status,
    holdReason: decision.holdReason,
  });

  if (decision.screen && decision.screen.band !== "low") {
    await recordCommentScreen(created._id.toString(), decision.screen).catch((err: unknown) =>
      logger.warn({ err }, "could not record the comment screening result"),
    );
  }
  if (decision.status === "published") {
    await recordServerEvent("comment", data.postId);
    await notifyAboutComment(actor, post, parent?.authorUserId.toString() ?? null, created._id.toString());
  }
  return { id: created._id.toString(), status: decision.status };
}

async function notifyAboutComment(
  commenter: { userId: string },
  post: { title: string; path: string; ownerUserId: string | null },
  parentAuthorUserId: string | null,
  commentId: string,
): Promise<void> {
  const link = `${post.path}#comment-${commentId}`;
  const targets = new Map<string, { type: string; title: string }>();
  if (post.ownerUserId) targets.set(post.ownerUserId, { type: "comment.new", title: `New comment on “${post.title}”` });
  if (parentAuthorUserId) {
    targets.set(parentAuthorUserId, { type: "comment.reply", title: `New reply on “${post.title}”` });
  }
  for (const [userId, n] of targets) {
    if (userId === commenter.userId) continue;
    await notifyUser(userId, { ...n, link });
  }
}

/**
 * The published conversation under a post, oldest first. Removed comments with replies stay as
 * placeholders so threads keep their shape; the viewer also sees their own held comments.
 */
export async function listPublicComments(viewer: Actor | null, input: unknown): Promise<PublicCommentDTO[]> {
  const { postId } = listCommentsSchema.parse(input);
  const viewerId = viewer?.userId ?? null;
  const rows = await Comments().find({ postId }).sort({ createdAt: 1, _id: 1 }).limit(500).lean<CommentDoc[]>();

  const visible = (c: CommentDoc) =>
    !c.deletedAt &&
    (c.status === "published" ||
      (viewerId !== null && c.authorUserId.toString() === viewerId && c.status === "pending"));
  const byId = new Map(rows.map((c) => [c._id.toString(), c]));
  // Keep removed comments only when a visible comment sits below them.
  const keep = new Set<string>();
  for (const c of rows) {
    if (!visible(c)) continue;
    for (let cur: CommentDoc | undefined = c; cur; cur = cur.parentId ? byId.get(cur.parentId.toString()) : undefined) {
      keep.add(cur._id.toString());
    }
  }
  const names = await getDisplayNames(
    rows.filter((c) => keep.has(c._id.toString())).map((c) => c.authorUserId.toString()),
  );
  const now = Date.now();
  return rows
    .filter((c) => keep.has(c._id.toString()))
    .map((c) => {
      const shown = visible(c);
      const mine = viewerId !== null && c.authorUserId.toString() === viewerId;
      return {
        id: c._id.toString(),
        parentId: c.parentId?.toString() ?? null,
        depth: c.depth,
        body: shown ? c.body : "",
        removed: !shown,
        authorName: shown ? (names.get(c.authorUserId.toString()) ?? "Reader") : "",
        createdAt: c.createdAt.toISOString(),
        edited: !!c.editedAt,
        mine: shown && mine,
        pending: shown && mine && c.status === "pending",
        canEdit: shown && mine && now - c.createdAt.getTime() <= EDIT_WINDOW_MS,
      };
    });
}

async function loadOwn(actor: Actor, id: string): Promise<CommentDoc> {
  const doc = await Comments().findOne({ _id: id, deletedAt: null }).lean<CommentDoc>();
  if (!doc || doc.authorUserId.toString() !== actor.userId) throw errors.notFound("Comment not found.");
  return doc;
}

export async function editComment(actor: Actor, input: unknown): Promise<{ status: CommentStatus }> {
  const data = editCommentSchema.parse(input);
  const doc = await loadOwn(actor, data.id);
  if (!["published", "pending"].includes(doc.status)) throw errors.notFound("Comment not found.");
  if (Date.now() - doc.createdAt.getTime() > EDIT_WINDOW_MS) {
    throw errors.unprocessable("Comments can be edited for 15 minutes after posting.");
  }
  // An edited comment is checked again, like a new one, unless a moderator wrote it.
  const decision = await decideStatus(actor, doc.postId.toString(), data.body, false);
  const status = doc.status === "pending" ? "pending" : decision.status;
  await Comments().updateOne(
    { _id: doc._id },
    {
      $set: {
        body: data.body,
        status,
        holdReason: status === "pending" ? decision.holdReason || doc.holdReason : "",
        editedAt: new Date(),
      },
    },
  );
  if (decision.screen && decision.screen.band !== "low") {
    await recordCommentScreen(doc._id.toString(), decision.screen).catch((err: unknown) =>
      logger.warn({ err }, "could not record the comment screening result"),
    );
  }
  return { status };
}

export async function deleteOwnComment(actor: Actor, id: string): Promise<void> {
  const doc = await loadOwn(actor, id);
  await Comments().updateOne({ _id: doc._id }, { $set: { deletedAt: new Date() } });
}

export async function listOwnComments(actor: Actor, limit = 100): Promise<OwnCommentDTO[]> {
  const rows = await Comments()
    .find({ authorUserId: actor.userId, deletedAt: null })
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit)
    .lean<CommentDoc[]>();
  const posts = await getPublicPostRefs(rows.map((c) => c.postId.toString()));
  return rows.map((c) => {
    const post = posts.get(c.postId.toString());
    return {
      id: c._id.toString(),
      body: c.body,
      status: c.status,
      createdAt: c.createdAt.toISOString(),
      post: post ? { title: post.title, path: post.path } : null,
    };
  });
}

// ---- moderation ------------------------------------------------------------------------

function requireModerator(actor: Actor): void {
  if (!can(actor, "comment.moderate")) throw errors.forbidden();
}

export async function listCommentsForModeration(
  actor: Actor,
  input: unknown,
): Promise<{ items: ModerationCommentDTO[]; nextBefore: string | null; counts: Record<CommentStatus, number> }> {
  requireModerator(actor);
  const { status, before, limit } = moderationQueueSchema.parse(input);
  const filter: Record<string, unknown> = { status, deletedAt: null };
  if (before) {
    const date = new Date(before);
    if (Number.isNaN(date.getTime())) throw errors.validation("Invalid cursor.");
    filter.createdAt = { $lt: date };
  }
  const [rows, grouped] = await Promise.all([
    Comments()
      .find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit + 1)
      .lean<CommentDoc[]>(),
    Comments().aggregate<{ _id: CommentStatus; n: number }>([
      { $match: { deletedAt: null } },
      { $group: { _id: "$status", n: { $sum: 1 } } },
    ]),
  ]);
  const page = rows.slice(0, limit);
  const [names, posts] = await Promise.all([
    getDisplayNames(page.map((c) => c.authorUserId.toString())),
    getPublicPostRefs(page.map((c) => c.postId.toString())),
  ]);
  const counts: Record<CommentStatus, number> = { pending: 0, published: 0, rejected: 0, spam: 0 };
  for (const g of grouped) counts[g._id] = g.n;
  return {
    items: page.map((c) => {
      const post = posts.get(c.postId.toString());
      return {
        id: c._id.toString(),
        body: c.body,
        status: c.status,
        holdReason: c.holdReason,
        authorName: names.get(c.authorUserId.toString()) ?? "Unknown",
        createdAt: c.createdAt.toISOString(),
        post: post ? { title: post.title, path: post.path } : null,
      };
    }),
    nextBefore: rows.length > limit ? (page.at(-1)?.createdAt.toISOString() ?? null) : null,
    counts,
  };
}

export async function moderateComment(actor: Actor, input: unknown): Promise<{ status: CommentStatus }> {
  requireModerator(actor);
  const { id, status } = moderateCommentSchema.parse(input);
  const doc = await Comments().findOne({ _id: id, deletedAt: null }).lean<CommentDoc>();
  if (!doc) throw errors.notFound("Comment not found.");
  if (doc.status === status) return { status };
  await Comments().updateOne(
    { _id: doc._id },
    { $set: { status, moderatedBy: oid(actor.userId), moderatedAt: new Date(), holdReason: "" } },
  );
  await recordAudit({
    actor,
    action: `comment.${status}`,
    targetType: "comment",
    targetId: id,
    meta: { from: doc.status },
  });
  const post = (await getPublicPostRefs([doc.postId.toString()])).get(doc.postId.toString());
  if (status === "published" && doc.status === "pending" && post) {
    await recordServerEvent("comment", doc.postId.toString());
    await notifyUser(doc.authorUserId.toString(), {
      type: "comment.approved",
      title: "Your comment was approved",
      link: `${post.path}#comment-${id}`,
    });
    await notifyAboutComment({ userId: doc.authorUserId.toString() }, post, null, id);
  } else if (status !== "published" && doc.status === "pending") {
    await notifyUser(doc.authorUserId.toString(), {
      type: "comment.rejected",
      title: "Your comment was not published",
    });
  }
  return { status };
}
