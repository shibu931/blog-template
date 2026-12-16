import { Types } from "mongoose";
import { beforeEach, describe, expect, it } from "vitest";
import { resolveDayRange, previousRange } from "@/lib/date-range";
import { AuditLogs, countAuditEvents, listAuditActions, listAuditLogs } from "@/modules/audit";
import {
  countUnreadNotifications,
  listNotifications,
  listRecentNotifications,
  markNotificationsRead,
  notifyUser,
} from "@/modules/notifications";
import { getSettings, invalidateSettingsCache, updateSettings } from "@/modules/settings";
import {
  changeUserRole,
  getUserForAdmin,
  getUserLabels,
  getUserStats,
  listUsers,
  suspendUser,
  unsuspendUser,
  Users,
} from "@/modules/users";
import { resetDatabases } from "../support/db";
import { actorFor, makeActor, makeUser, setupRbac } from "../support/factories";

const forbidden = { code: "FORBIDDEN" };

describe("admin read models", () => {
  beforeEach(async () => {
    await resetDatabases();
    await setupRbac();
    invalidateSettingsCache();
  });

  describe("users", () => {
    it("lists, filters and searches users for holders of user.read only", async () => {
      const { actor: admin } = await makeActor("admin");
      const { actor: author } = await makeActor("author");
      await makeUser("user", { name: "Ada Lovelace", username: "ada", email: "ada@example.com" });
      const grace = await makeUser("moderator", { name: "Grace Hopper", username: "grace", email: "g@example.org" });
      await suspendUser(admin, { userId: grace.id, reason: "Testing suspension" });

      const base = { sort: "createdAt", dir: "desc" } as const;
      expect((await listUsers(admin, base)).items).toHaveLength(4);
      expect((await listUsers(admin, { ...base, q: "ADA" })).items.map((u) => u.username)).toEqual(["ada"]);
      expect((await listUsers(admin, { ...base, q: "hopper" })).items.map((u) => u.username)).toEqual(["grace"]);
      expect((await listUsers(admin, { ...base, q: "g@example" })).items.map((u) => u.username)).toEqual(["grace"]);
      // Regex metacharacters are literal.
      expect((await listUsers(admin, { ...base, q: ".*" })).items).toHaveLength(0);
      expect((await listUsers(admin, { ...base, roleKey: "moderator" })).items.map((u) => u.id)).toEqual([grace.id]);
      expect((await listUsers(admin, { ...base, status: "suspended" })).items.map((u) => u.id)).toEqual([grace.id]);
      const byName = await listUsers(admin, { sort: "name", dir: "asc" });
      expect(byName.items[0]!.name).toBe("Ada Lovelace");
      // DTOs never carry the password hash.
      expect(JSON.stringify(byName.items)).not.toContain("argon2");

      await expect(listUsers(author, base)).rejects.toMatchObject(forbidden);
      await expect(getUserForAdmin(author, grace.id)).rejects.toMatchObject(forbidden);
    });

    it("returns details with active session count, or null for unknown ids", async () => {
      const { actor: admin } = await makeActor("admin");
      const target = await makeUser("user");
      const detail = await getUserForAdmin(admin, target.id);
      expect(detail).toMatchObject({ user: { id: target.id }, activeSessions: 0 });
      expect(await getUserForAdmin(admin, new Types.ObjectId().toString())).toBeNull();
      expect(await getUserForAdmin(admin, "not-an-id")).toBeNull();
    });

    it("computes stats with zero-filled daily sign-ups", async () => {
      const { actor: admin } = await makeActor("admin");
      const now = new Date();
      const range = resolveDayRange({}, now, 7);
      const users = await Promise.all([makeUser(), makeUser()]);
      // Move one sign-up two days back and one into the previous period.
      await Users().collection.updateOne(
        { _id: new Types.ObjectId(users[0]!.id) },
        { $set: { createdAt: new Date(now.getTime() - 2 * 86_400_000) } },
      );
      await Users().collection.updateOne(
        { _id: new Types.ObjectId(users[1]!.id) },
        { $set: { createdAt: new Date(now.getTime() - 9 * 86_400_000) } },
      );

      const stats = await getUserStats(admin, range, previousRange(range));
      expect(stats.total).toBe(3);
      expect(stats.newInRange).toBe(2); // admin (today) + users[0]
      expect(stats.newInPreviousRange).toBe(1);
      expect(stats.signupsByDay).toHaveLength(7);
      expect(stats.signupsByDay.reduce((s, d) => s + d.count, 0)).toBe(2);
      expect(stats.signupsByDay.at(-1)).toEqual({ day: now.toISOString().slice(0, 10), count: 1 });

      const { actor: moderator } = await makeActor("moderator");
      await expect(getUserStats(moderator, range, previousRange(range))).rejects.toMatchObject(forbidden);
    });

    it("labels ids for audit readers", async () => {
      const { actor: admin } = await makeActor("admin");
      const u = await makeUser("user", { name: "Label Me" });
      const labels = await getUserLabels(admin, [u.id, u.id, "bogus"]);
      expect([...labels.entries()]).toEqual([[u.id, { name: "Label Me", username: u.username }]]);
      const { actor: author } = await makeActor("author");
      await expect(getUserLabels(author, [u.id])).rejects.toMatchObject(forbidden);
    });
  });

  describe("audit log", () => {
    it("is readable with audit.read only, filterable, newest first", async () => {
      const { actor: admin } = await makeActor("admin");
      const target = await makeUser("user");
      await changeUserRole(admin, { userId: target.id, roleKey: "author" });
      await updateSettings(admin, "auth", { registrationOpen: false });

      const range = resolveDayRange({}, new Date());
      const all = await listAuditLogs(admin, { range });
      expect(all.items.map((e) => e.action)).toEqual(["settings.updated", "user.role_changed"]);
      expect(all.items[1]).toMatchObject({
        actorUserId: admin.userId,
        targetType: "user",
        targetId: target.id,
        changes: { roleKey: ["user", "author"] },
      });

      expect((await listAuditLogs(admin, { action: "settings.updated" })).items).toHaveLength(1);
      expect((await listAuditLogs(admin, { targetType: "user", targetId: target.id })).items).toHaveLength(1);
      expect((await listAuditLogs(admin, { actorUserId: admin.userId })).items).toHaveLength(2);
      expect((await listAuditLogs(admin, { actorUserId: "nope" })).items).toHaveLength(0);
      expect(await listAuditActions(admin)).toEqual(["settings.updated", "user.role_changed"]);
      expect(await countAuditEvents(admin, range)).toBe(2);

      const old = resolveDayRange({ from: "2020-01-01", to: "2020-01-31" }, new Date());
      expect((await listAuditLogs(admin, { range: old })).items).toHaveLength(0);

      const { actor: moderator } = await makeActor("moderator");
      await expect(listAuditLogs(moderator, {})).rejects.toMatchObject(forbidden);
      await expect(listAuditActions(moderator)).rejects.toMatchObject(forbidden);
    });

    it("exposes no way to modify entries (append-only API)", async () => {
      const auditModule = await import("@/modules/audit");
      const names = Object.keys(auditModule);
      expect(names.filter((n) => /update|delete|remove|edit/i.test(n))).toEqual([]);
      expect(await AuditLogs().countDocuments()).toBe(0);
    });
  });

  describe("notifications", () => {
    it("notifies a user when their role changes or suspension is lifted", async () => {
      const { actor: admin } = await makeActor("admin");
      const target = await makeUser("user");
      const targetActor = await actorFor(target);
      await changeUserRole(admin, { userId: target.id, roleKey: "author" });
      await suspendUser(admin, { userId: target.id, reason: "Spam reports" });
      await unsuspendUser(admin, target.id);

      const items = await listRecentNotifications(targetActor);
      expect(items.map((n) => n.type)).toEqual(["account.unsuspended", "account.role_changed"]);
      expect(items[1]).toMatchObject({
        title: "Your role was changed",
        body: "You are now: Author.",
        link: "/account",
        read: false,
      });
      expect(await countUnreadNotifications(targetActor)).toBe(2);
      // The admin got nothing.
      expect(await listRecentNotifications(admin)).toEqual([]);
    });

    it("marks only the actor's own notifications read", async () => {
      const { user: a, actor: actorA } = await makeActor("author");
      const { user: b, actor: actorB } = await makeActor("author");
      await notifyUser(a.id, { type: "t", title: "For A" });
      await notifyUser(b.id, { type: "t", title: "For B" });
      const [bNote] = await listRecentNotifications(actorB);

      // A tries to mark B's notification read by id: nothing changes.
      expect(await markNotificationsRead(actorA, [bNote!.id])).toBe(0);
      expect(await countUnreadNotifications(actorB)).toBe(1);

      expect(await markNotificationsRead(actorA)).toBe(1);
      expect(await countUnreadNotifications(actorA)).toBe(0);
      expect(await countUnreadNotifications(actorB)).toBe(1);
      expect((await listNotifications(actorA, { unreadOnly: true })).items).toEqual([]);
      expect((await listNotifications(actorA, { unreadOnly: false })).items).toHaveLength(1);
    });

    it("keeps only same-site links", async () => {
      const { user, actor } = await makeActor("author");
      for (const link of ["https://evil.example/x", "//evil.example", "javascript:alert(1)", "/admin/users?x=1"]) {
        await notifyUser(user.id, { type: "t", title: link, link });
      }
      const items = await listRecentNotifications(actor);
      expect(Object.fromEntries(items.map((n) => [n.title, n.link]))).toEqual({
        "https://evil.example/x": null,
        "//evil.example": null,
        "javascript:alert(1)": null,
        "/admin/users?x=1": "/admin/users?x=1",
      });
    });
  });

  describe("settings", () => {
    it("lets settings.site holders change registration; others are refused", async () => {
      const { actor: admin } = await makeActor("admin");
      const { actor: moderator } = await makeActor("moderator");
      expect(await getSettings("auth")).toEqual({ registrationOpen: true });
      await expect(updateSettings(moderator, "auth", { registrationOpen: false })).rejects.toMatchObject(forbidden);
      await updateSettings(admin, "auth", { registrationOpen: false });
      expect(await getSettings("auth")).toEqual({ registrationOpen: false });
    });
  });
});
