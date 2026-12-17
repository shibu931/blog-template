import { describe, expect, it } from "vitest";
import { ADMIN_NAV, segmentTitle, visibleNav } from "@/app/admin/_lib/nav";
import { SYSTEM_ROLES } from "@/modules/rbac/system-roles";

const hrefsFor = (role: keyof typeof SYSTEM_ROLES) =>
  visibleNav(new Set(SYSTEM_ROLES[role].permissions)).flatMap((g) => g.items.map((i) => i.href));

describe("admin navigation", () => {
  it("is filtered by permission per role", () => {
    const all = ADMIN_NAV.flatMap((g) => g.items.map((i) => i.href));
    expect(hrefsFor("super_admin")).toEqual(all);
    // The Story Importer is the only item an Admin does not get (Super Admin only).
    expect(hrefsFor("admin")).toEqual(all.filter((h) => h !== "/admin/importer"));
    expect(all).toContain("/admin/importer");
    expect(hrefsFor("moderator")).toEqual([
      "/admin",
      "/admin/notifications",
      "/admin/posts",
      "/admin/comments",
      "/admin/moderation",
    ]);
    expect(hrefsFor("author")).toEqual([
      "/admin",
      "/admin/notifications",
      "/admin/posts",
      "/admin/author",
      "/admin/media",
    ]);
    expect(hrefsFor("user")).toEqual([]);
  });

  it("drops empty groups", () => {
    const groups = visibleNav(new Set(SYSTEM_ROLES.author.permissions));
    expect(groups.map((g) => g.label)).toEqual(["General", "Content"]);
  });

  it("names known segments for breadcrumbs", () => {
    expect(segmentTitle("/admin/users")).toBe("Users");
    expect(segmentTitle("/admin/users/0123")).toBeNull();
    expect(segmentTitle("/admin/posts")).toBe("Posts");
    expect(segmentTitle("/admin/posts/new")).toBe("New");
    expect(segmentTitle("/admin/posts/0123/revisions")).toBe("Revisions");
  });

  it("does not name sections the viewer cannot open", () => {
    const adminNav = visibleNav(new Set(SYSTEM_ROLES.admin.permissions));
    expect(segmentTitle("/admin/importer", adminNav)).toBeNull();
    expect(segmentTitle("/admin/importer/history", adminNav)).toBeNull();
    const superNav = visibleNav(new Set(SYSTEM_ROLES.super_admin.permissions));
    expect(segmentTitle("/admin/importer", superNav)).toBe("Story Importer");
    expect(segmentTitle("/admin/importer/history", superNav)).toBe("Import history");
  });
});
