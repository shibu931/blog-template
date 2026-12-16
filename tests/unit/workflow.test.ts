import { describe, expect, it } from "vitest";
import {
  allowedActions,
  canDeletePost,
  canEditContent,
  canReadPost,
  canRestoreRevision,
  statusAfterEdit,
  targetStatus,
  type PostAccessContext,
  type WorkflowSettings,
} from "@/modules/posts/shared";
import type { PostStatus, WorkflowAction } from "@/modules/posts/shared";
import { SYSTEM_ROLES } from "@/modules/rbac";

const DEFAULTS: WorkflowSettings = { requireReview: true, publishOnApprove: false };

function ctx(
  role: keyof typeof SYSTEM_ROLES,
  status: PostStatus,
  overrides: Partial<PostAccessContext> = {},
): PostAccessContext {
  return {
    status,
    isOwner: false,
    hasLive: status === "published" || status === "scheduled",
    everPublished: status === "published" || status === "scheduled",
    deleted: false,
    permissions: new Set(SYSTEM_ROLES[role].permissions),
    settings: DEFAULTS,
    ...overrides,
  };
}

const actions = (c: PostAccessContext) => [...allowedActions(c)].sort();
const sorted = (a: WorkflowAction[]) => [...a].sort();

describe("post workflow", () => {
  describe("authors (review required)", () => {
    const own = (status: PostStatus, o: Partial<PostAccessContext> = {}) =>
      ctx("author", status, { isOwner: true, ...o });

    it("submit drafts and changes-requested posts; cannot publish or review", () => {
      expect(actions(own("draft"))).toEqual(sorted(["submit", "archive"]));
      expect(actions(own("rejected"))).toEqual(sorted(["submit", "archive"]));
      expect(actions(own("pending_review"))).toEqual(["withdraw"]);
    });

    it("publish or schedule their own approved post", () => {
      expect(actions(own("approved"))).toEqual(sorted(["publish", "archive"]));
    });

    it("cannot schedule without post.schedule", () => {
      expect(allowedActions(own("approved")).has("schedule")).toBe(false);
    });

    it("have no actions on someone else's post (spec 1)", () => {
      for (const status of ["draft", "pending_review", "approved", "published", "rejected"] as const) {
        const other = ctx("author", status);
        expect(canReadPost(other)).toBe(false);
        expect(canEditContent(other)).toBe(false);
        expect(actions(other)).toEqual([]);
        expect(canDeletePost(other)).toBe(false);
      }
    });

    it("edit own content in draft/rejected/approved/published but not while in review or scheduled", () => {
      expect(canEditContent(own("draft"))).toBe(true);
      expect(canEditContent(own("rejected"))).toBe(true);
      expect(canEditContent(own("approved"))).toBe(true);
      expect(canEditContent(own("published"))).toBe(true);
      expect(canEditContent(own("pending_review"))).toBe(false);
      expect(canEditContent(own("scheduled"))).toBe(false);
      expect(canEditContent(own("archived"))).toBe(false);
      expect(canEditContent(own("flagged"))).toBe(false);
    });

    it("editing approved or published content sends it back to draft", () => {
      expect(statusAfterEdit(own("approved"))).toBe("draft");
      expect(statusAfterEdit(own("published"))).toBe("draft");
      expect(statusAfterEdit(own("rejected"))).toBe("rejected");
    });

    it("delete only never-published drafts", () => {
      expect(canDeletePost(own("draft"))).toBe(true);
      expect(canDeletePost(own("rejected"))).toBe(true);
      expect(canDeletePost(own("draft", { everPublished: true }))).toBe(false);
      expect(canDeletePost(own("approved"))).toBe(false);
      expect(canDeletePost(own("published"))).toBe(false);
    });

    it("publish directly when review is not required", () => {
      const settings = { requireReview: false, publishOnApprove: false };
      expect(actions(own("draft", { settings }))).toEqual(sorted(["submit", "publish", "archive"]));
    });

    it("cannot restore revisions without the permission", () => {
      expect(canRestoreRevision(own("draft"))).toBe(false);
    });
  });

  describe("moderators", () => {
    it("review others' submissions but not their own", () => {
      expect(actions(ctx("moderator", "pending_review"))).toEqual(sorted(["approve", "reject", "flag"]));
      expect(allowedActions(ctx("moderator", "pending_review", { isOwner: true })).has("approve")).toBe(false);
    });

    it("read but cannot edit or publish", () => {
      const c = ctx("moderator", "approved");
      expect(canReadPost(c)).toBe(true);
      expect(canEditContent(c)).toBe(false);
      expect(allowedActions(c).has("publish")).toBe(false);
    });

    it("flag live posts and lift flags", () => {
      expect(actions(ctx("moderator", "published"))).toEqual(["flag"]);
      expect(actions(ctx("moderator", "flagged"))).toEqual(["unflag"]);
      // A private draft is not a moderation matter.
      expect(allowedActions(ctx("moderator", "draft")).has("flag")).toBe(false);
    });
  });

  describe("admins", () => {
    it("override the workflow: publish from any working state", () => {
      for (const status of ["draft", "rejected", "pending_review", "approved"] as const) {
        expect(allowedActions(ctx("admin", status, { hasLive: false })).has("publish")).toBe(true);
        expect(allowedActions(ctx("admin", status, { hasLive: false })).has("schedule")).toBe(true);
      }
    });

    it("cannot schedule a post that is already live", () => {
      expect(allowedActions(ctx("admin", "approved", { hasLive: true })).has("schedule")).toBe(false);
      expect(allowedActions(ctx("admin", "published")).has("schedule")).toBe(false);
    });

    it("edit others' posts without dropping them back to draft", () => {
      const c = ctx("admin", "published");
      expect(canEditContent(c)).toBe(true);
      expect(statusAfterEdit(c)).toBe("published");
    });

    it("unschedule, unarchive and delete anything", () => {
      expect(allowedActions(ctx("admin", "scheduled")).has("unschedule")).toBe(true);
      expect(allowedActions(ctx("admin", "archived")).has("unarchive")).toBe(true);
      expect(canDeletePost(ctx("admin", "published"))).toBe(true);
    });
  });

  it("deleted posts are only visible to post.delete.any and allow nothing", () => {
    expect(canReadPost(ctx("admin", "draft", { deleted: true }))).toBe(true);
    expect(actions(ctx("admin", "draft", { deleted: true }))).toEqual([]);
    expect(canEditContent(ctx("admin", "draft", { deleted: true }))).toBe(false);
    expect(canReadPost(ctx("author", "draft", { deleted: true, isOwner: true }))).toBe(false);
  });

  it("users and guests see nothing", () => {
    expect(canReadPost(ctx("user", "published", { isOwner: true }))).toBe(false);
    expect(canReadPost(ctx("user", "published", { permissions: new Set() }))).toBe(false);
  });

  it("maps transitions to statuses", () => {
    expect(targetStatus("submit", DEFAULTS)).toBe("pending_review");
    expect(targetStatus("approve", DEFAULTS)).toBe("approved");
    expect(targetStatus("approve", { ...DEFAULTS, publishOnApprove: true })).toBe("published");
    expect(targetStatus("reject", DEFAULTS)).toBe("rejected");
    expect(targetStatus("schedule", DEFAULTS)).toBe("scheduled");
    expect(targetStatus("unschedule", DEFAULTS)).toBe("approved");
    expect(targetStatus("unarchive", DEFAULTS)).toBe("draft");
    expect(targetStatus("withdraw", DEFAULTS)).toBe("draft");
  });
});
