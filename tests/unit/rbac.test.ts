import { describe, expect, it } from "vitest";
import {
  ALL_PERMISSIONS,
  can,
  canGrantRole,
  outranks,
  SUPER_ADMIN_ONLY,
  SYSTEM_ROLES,
  type Actor,
  type Permission,
} from "@/modules/rbac";

const actorOf = (key: keyof typeof SYSTEM_ROLES): Actor => ({
  userId: "u",
  roleKey: key,
  rank: SYSTEM_ROLES[key].rank,
  permissions: new Set(SYSTEM_ROLES[key].permissions),
  authorId: null,
});

describe("permission catalog and system roles", () => {
  it("system roles only reference catalog permissions, without duplicates", () => {
    for (const role of Object.values(SYSTEM_ROLES)) {
      expect(new Set(role.permissions).size).toBe(role.permissions.length);
      for (const p of role.permissions) expect(ALL_PERMISSIONS).toContain(p);
    }
  });

  it("super admin has every permission", () => {
    expect(new Set(SYSTEM_ROLES.super_admin.permissions)).toEqual(new Set(ALL_PERMISSIONS));
  });

  it("only super admin holds super-admin-only permissions", () => {
    for (const role of Object.values(SYSTEM_ROLES)) {
      if (role.key === "super_admin") continue;
      for (const p of SUPER_ADMIN_ONLY) expect(role.permissions, `${role.key} must not have ${p}`).not.toContain(p);
    }
  });

  it("ranks are strictly ordered", () => {
    const ranks = ["super_admin", "admin", "moderator", "author", "user"].map(
      (k) => SYSTEM_ROLES[k as keyof typeof SYSTEM_ROLES].rank,
    );
    expect([...ranks].sort((a, b) => b - a)).toEqual(ranks);
    expect(new Set(ranks).size).toBe(ranks.length);
  });
});

/**
 * The role × permission matrix from ARCHITECTURE.md §5.2. Each row lists permissions a
 * role must have (✔) and must not have (✘). Spec scenarios 1–2 are covered here at the
 * permission level and again by integration tests at the service level.
 */
const MATRIX: Record<keyof typeof SYSTEM_ROLES, { has: Permission[]; lacks: Permission[] }> = {
  super_admin: { has: ["settings.system", "role.manage", "admin.manage", "audit.read", "importer.manage"], lacks: [] },
  admin: {
    has: [
      "user.manage",
      "post.publish.any",
      "theme.publish",
      "seo.manage",
      "analytics.site",
      "moderation.rules.manage",
    ],
    lacks: ["settings.system", "role.manage", "admin.manage", "importer.manage"],
  },
  moderator: {
    has: ["dashboard.access", "post.review", "moderation.decide", "comment.moderate", "post.read.any"],
    lacks: [
      "settings.system",
      "settings.site",
      "user.manage",
      "post.update.any",
      "post.publish.any",
      "analytics.site",
      "theme.edit",
      "audit.read",
    ],
  },
  author: {
    has: ["dashboard.access", "post.create", "post.update.own", "post.submit", "media.upload", "analytics.author.own"],
    lacks: [
      "post.update.any",
      "post.read.any",
      "post.publish.any",
      "post.review",
      "analytics.author.any",
      "analytics.site",
      "user.read",
      "settings.site",
    ],
  },
  user: {
    has: ["comment.create", "reaction.create", "report.create"],
    lacks: ["dashboard.access", "post.create", "media.upload", "moderation.queue", "user.read"],
  },
};

describe.each(Object.entries(MATRIX))("role %s", (key, { has, lacks }) => {
  const actor = actorOf(key as keyof typeof SYSTEM_ROLES);
  it.each(has)("has %s", (p) => expect(can(actor, p)).toBe(true));
  if (lacks.length) it.each(lacks)("lacks %s", (p) => expect(can(actor, p)).toBe(false));
});

describe("rank and grant rules", () => {
  it("can() is false for guests", () => {
    expect(can(null, "comment.create")).toBe(false);
  });

  it("only strictly higher ranks may manage a user; super admin manages anyone", () => {
    expect(outranks(actorOf("admin"), SYSTEM_ROLES.moderator.rank)).toBe(true);
    expect(outranks(actorOf("admin"), SYSTEM_ROLES.admin.rank)).toBe(false);
    expect(outranks(actorOf("admin"), SYSTEM_ROLES.super_admin.rank)).toBe(false);
    expect(outranks(actorOf("moderator"), SYSTEM_ROLES.author.rank)).toBe(true);
    expect(outranks(actorOf("super_admin"), SYSTEM_ROLES.super_admin.rank)).toBe(true);
  });

  it("cannot grant a role of equal/higher rank or with permissions one lacks", () => {
    const admin = actorOf("admin");
    expect(canGrantRole(admin, SYSTEM_ROLES.author)).toBe(true);
    expect(canGrantRole(admin, SYSTEM_ROLES.moderator)).toBe(true);
    expect(canGrantRole(admin, SYSTEM_ROLES.admin)).toBe(false);
    expect(canGrantRole(admin, SYSTEM_ROLES.super_admin)).toBe(false);
    // A custom low-rank role carrying a super-admin-only permission cannot be granted by an admin.
    expect(canGrantRole(admin, { rank: 20, permissions: ["settings.system"] })).toBe(false);
    expect(canGrantRole(actorOf("super_admin"), SYSTEM_ROLES.super_admin)).toBe(true);
  });
});
