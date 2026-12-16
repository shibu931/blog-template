import type { Permission } from "@/modules/rbac/shared";
import type { PostStatus, WorkflowAction } from "./schemas";

/**
 * The publishing workflow as a pure function of (post state, actor, settings).
 * The service enforces it; the editor UI uses the same function to show only the buttons
 * that will work. Pure and client-safe; tested transition by transition.
 *
 *   draft ──submit──▶ pending_review ──approve──▶ approved ──publish──▶ published
 *     ▲                 │    │                      │  └──schedule──▶ scheduled ──(time)──▶ published
 *     └────withdraw─────┘    └──reject──▶ rejected   └◀──unschedule──┘
 *
 * plus archive/unarchive, flag/unflag (moderation hold) and direct publishing for those
 * allowed to skip review (`post.publish.any`, `post.publish.own`, or review disabled).
 *
 * `status` describes the working copy. What readers see is the separate `live` copy,
 * which only publish/schedule set; editing a live post never changes it until the edit
 * passes the workflow again.
 */

export interface WorkflowSettings {
  requireReview: boolean;
  publishOnApprove: boolean;
}

export interface PostAccessContext {
  status: PostStatus;
  /** The actor is the post's author. */
  isOwner: boolean;
  /** A public (`live`) copy exists. */
  hasLive: boolean;
  /** The post has been public at some point (affects deletion). */
  everPublished: boolean;
  deleted: boolean;
  permissions: ReadonlySet<Permission>;
  settings: WorkflowSettings;
}

const has = (ctx: PostAccessContext, p: Permission) => ctx.permissions.has(p);

function ownerMayPublish(ctx: PostAccessContext): boolean {
  if (!ctx.isOwner) return false;
  return has(ctx, "post.publish.own") || (!ctx.settings.requireReview && has(ctx, "post.submit"));
}

export function canReadPost(ctx: PostAccessContext): boolean {
  if (ctx.deleted) return has(ctx, "post.delete.any");
  return (
    (ctx.isOwner && has(ctx, "post.read.own")) ||
    has(ctx, "post.read.any") ||
    has(ctx, "post.update.any") ||
    has(ctx, "post.publish.any")
  );
}

/** Whether the working copy (fields, body) may be edited now. */
export function canEditContent(ctx: PostAccessContext): boolean {
  if (ctx.deleted || !canReadPost(ctx)) return false;
  if (has(ctx, "post.update.any")) return ctx.status !== "archived" && ctx.status !== "scheduled";
  if (ctx.isOwner && has(ctx, "post.update.own")) {
    return ["draft", "rejected", "approved", "published"].includes(ctx.status);
  }
  return false;
}

/**
 * Status after an edit: changing approved or published content sends it back to draft
 * (it must be reviewed again), unless the editor may publish anything.
 */
export function statusAfterEdit(ctx: PostAccessContext): PostStatus {
  if ((ctx.status === "approved" || ctx.status === "published") && !has(ctx, "post.publish.any")) return "draft";
  return ctx.status;
}

function mayPublishFrom(ctx: PostAccessContext): boolean {
  if (ctx.status === "approved") {
    return (ctx.isOwner && has(ctx, "post.submit")) || has(ctx, "post.publish.any") || ownerMayPublish(ctx);
  }
  if (["draft", "rejected", "pending_review", "published"].includes(ctx.status)) {
    return has(ctx, "post.publish.any") || ownerMayPublish(ctx);
  }
  return false;
}

export function allowedActions(ctx: PostAccessContext): Set<WorkflowAction> {
  const out = new Set<WorkflowAction>();
  if (ctx.deleted || !canReadPost(ctx)) return out;
  const reviewer = has(ctx, "post.review") && !ctx.isOwner;
  const ownerWrites = ctx.isOwner && has(ctx, "post.update.own");
  const publishAny = has(ctx, "post.publish.any");

  switch (ctx.status) {
    case "draft":
    case "rejected":
      if (ctx.isOwner && has(ctx, "post.submit")) out.add("submit");
      break;
    case "pending_review":
      if ((ctx.isOwner && has(ctx, "post.submit")) || has(ctx, "post.update.any")) out.add("withdraw");
      if (reviewer) {
        out.add("approve");
        out.add("reject");
      }
      break;
    case "scheduled":
      if ((ctx.isOwner && (has(ctx, "post.schedule") || has(ctx, "post.submit"))) || publishAny) out.add("unschedule");
      break;
    case "archived":
      if (ownerWrites || publishAny) out.add("unarchive");
      break;
    case "flagged":
      if (has(ctx, "moderation.decide")) out.add("unflag");
      break;
  }

  if (mayPublishFrom(ctx)) {
    out.add("publish");
    // Scheduling sets the first public copy ahead of time; a live post is updated directly.
    if (!ctx.hasLive && ctx.status !== "published" && (publishAny || (ctx.isOwner && has(ctx, "post.schedule")))) {
      out.add("schedule");
    }
  }
  if (["draft", "rejected", "approved", "published"].includes(ctx.status) && (ownerWrites || publishAny)) {
    out.add("archive");
  }
  if (
    has(ctx, "moderation.decide") &&
    ctx.status !== "flagged" &&
    ctx.status !== "archived" &&
    (ctx.hasLive || ["pending_review", "approved", "scheduled"].includes(ctx.status))
  ) {
    out.add("flag");
  }
  return out;
}

/** Status a transition leads to (`unflag` returns to the status saved when flagging). */
export function targetStatus(action: Exclude<WorkflowAction, "unflag">, settings: WorkflowSettings): PostStatus {
  switch (action) {
    case "submit":
      return "pending_review";
    case "withdraw":
      return "draft";
    case "approve":
      return settings.publishOnApprove ? "published" : "approved";
    case "reject":
      return "rejected";
    case "publish":
      return "published";
    case "schedule":
      return "scheduled";
    case "unschedule":
      return "approved";
    case "archive":
      return "archived";
    case "unarchive":
      return "draft";
    case "flag":
      return "flagged";
  }
}

/** Soft delete (to trash). */
export function canDeletePost(ctx: PostAccessContext): boolean {
  if (ctx.deleted) return false;
  if (has(ctx, "post.delete.any")) return true;
  return (
    ctx.isOwner &&
    has(ctx, "post.delete.own") &&
    !ctx.hasLive &&
    !ctx.everPublished &&
    (ctx.status === "draft" || ctx.status === "rejected")
  );
}

export function canRestoreRevision(ctx: PostAccessContext): boolean {
  return canEditContent(ctx) && has(ctx, "post.revision.restore");
}

export function canAddEditorialNote(ctx: PostAccessContext): boolean {
  if (ctx.deleted || !canReadPost(ctx)) return false;
  return ctx.isOwner || has(ctx, "post.review") || has(ctx, "post.update.any") || has(ctx, "post.publish.any");
}
