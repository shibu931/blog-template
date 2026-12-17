import { beforeEach, describe, expect, it } from "vitest";
import { AuditLogs } from "@/modules/audit";
import { applyTransition, createPost } from "@/modules/posts";
import type { Actor } from "@/modules/rbac";
import { deleteRedirect, listRedirects, resolveRedirect, saveRedirect } from "@/modules/redirects";
import { getHealthReport, listBrokenLinks, runLinkCheck } from "@/modules/seo";
import { sitemapChunkXml, sitemapIndexXml } from "@/modules/seo";
import { resetDatabases } from "../support/db";
import { makeActor, setupRbac } from "../support/factories";
import { COMMUTING, SOURDOUGH_A } from "../support/articles";

const docWithLinks = (...hrefs: string[]) => ({
  type: "doc",
  content: [
    {
      type: "paragraph",
      content: hrefs.flatMap((href, i) => [
        { type: "text", text: `link ${i}`, marks: [{ type: "link", attrs: { href } }] },
        { type: "text", text: " " },
      ]),
    },
  ],
});

describe("redirect manager", () => {
  let admin: Actor;
  let moderator: Actor;

  beforeEach(async () => {
    await resetDatabases();
    await setupRbac();
    admin = (await makeActor("admin")).actor;
    moderator = (await makeActor("moderator")).actor;
  });

  it("is admin-only on the server (spec test 2, 8)", async () => {
    await expect(saveRedirect(moderator, { from: "/a", to: "/b", type: 301, enabled: true })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(listRedirects(moderator)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(deleteRedirect(moderator, "0".repeat(24))).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("creates, resolves with hit counting, and audits", async () => {
    const saved = await saveRedirect(admin, { from: "/Old-Page/", to: "/content/new", type: 301, enabled: true });
    expect(saved.from).toBe("/old-page");
    expect(await resolveRedirect("/old-page")).toEqual({ to: "/content/new", type: 301 });
    expect(await resolveRedirect("/OLD-PAGE/")).toEqual({ to: "/content/new", type: 301 });
    expect((await listRedirects(admin)).items[0]!.hits).toBe(2);
    expect(await AuditLogs().countDocuments({ action: "redirect.create" })).toBe(1);

    await saveRedirect(admin, { from: "/old-page", to: "/content/new", type: 301, enabled: false }, saved.id);
    expect(await resolveRedirect("/old-page")).toBeNull();
  });

  it("refuses loops, duplicate sources and reserved paths; collapses chains", async () => {
    await saveRedirect(admin, { from: "/a", to: "/b", type: 301, enabled: true });
    await expect(saveRedirect(admin, { from: "/b", to: "/a", type: 301, enabled: true })).rejects.toMatchObject({
      code: "VALIDATION",
    });
    await expect(saveRedirect(admin, { from: "/a", to: "/c", type: 301, enabled: true })).rejects.toMatchObject({
      code: "CONFLICT",
    });
    await expect(
      saveRedirect(admin, { from: "/admin/users", to: "/x", type: 301, enabled: true }),
    ).rejects.toMatchObject({ code: "VALIDATION" });

    // /z → /a is collapsed straight to /b; later /b → /e repoints both /a and /z.
    const z = await saveRedirect(admin, { from: "/z", to: "/a", type: 302, enabled: true });
    expect(z.to).toBe("/b");
    await saveRedirect(admin, { from: "/b", to: "/e", type: 301, enabled: true });
    expect(await resolveRedirect("/a")).toEqual({ to: "/e", type: 301 });
    expect(await resolveRedirect("/z")).toEqual({ to: "/e", type: 302 });
  });
});

describe("sitemap and SEO health", () => {
  let admin: Actor;
  let moderator: Actor;

  const publish = async (input: Parameters<typeof createPost>[1]) => {
    const { id } = await createPost(admin, input);
    await applyTransition(admin, { id, action: "publish" });
    return id;
  };

  beforeEach(async () => {
    await resetDatabases();
    await setupRbac();
    admin = (await makeActor("admin")).actor;
    moderator = (await makeActor("moderator")).actor;
  });

  it("lists only crawlable published articles (spec tests 3, 9, 10)", async () => {
    await publish({ title: "Public one", slug: "public-one", body: SOURDOUGH_A });
    await publish({ title: "Unlisted", slug: "unlisted-one", body: COMMUTING, visibility: "unlisted" });
    await publish({ title: "Members", slug: "members-one", body: COMMUTING, visibility: "members" });
    await publish({
      title: "Hidden",
      slug: "noindex-one",
      body: COMMUTING,
      seo: { title: "", description: "", canonicalUrl: "", focusKeyword: "", noindex: true },
    });
    const archived = await publish({ title: "Archived", slug: "archived-one", body: COMMUTING });
    await applyTransition(admin, { id: archived, action: "archive" });
    await createPost(admin, { title: "Draft", slug: "draft-one", body: COMMUTING });

    const index = await sitemapIndexXml();
    expect(index).toContain("http://localhost:3000/sitemaps/0.xml");
    expect(index).toContain("http://localhost:3000/sitemaps/1.xml");
    expect(index).not.toContain("sitemaps/2.xml");

    const posts = (await sitemapChunkXml(1))!;
    expect(posts).toContain("http://localhost:3000/content/public-one");
    for (const hidden of ["unlisted-one", "members-one", "noindex-one", "archived-one", "draft-one"]) {
      expect(posts).not.toContain(hidden);
    }
    expect(await sitemapChunkXml(2)).toBeNull();
    expect(await sitemapChunkXml(-1)).toBeNull();
    expect(await sitemapChunkXml(0)).toContain("<loc>http://localhost:3000/</loc>");
  });

  it("builds a health report on seeded content and enforces permission (spec tests 2, 10)", async () => {
    await publish({ title: "Short and sweet", slug: "short", body: "Just a few words here." });
    await publish({ title: "Sourdough basics", slug: "sourdough", body: SOURDOUGH_A, excerpt: "x".repeat(100) });

    await expect(getHealthReport(moderator)).rejects.toMatchObject({ code: "FORBIDDEN" });
    const report = await getHealthReport(admin);
    expect(report.total).toBe(2);
    const short = report.rows.find((r) => r.path === "/content/short")!;
    const codes = short.issues.map((i) => i.code);
    expect(codes).toEqual(expect.arrayContaining(["no-description", "thin-content", "orphan"]));
    expect(report.rows[0]!.path).toBe("/content/short"); // worst first
    expect(report.counts.error).toBeGreaterThan(0);
  });

  it("finds broken links, skips private addresses, and clears them once fixed", async () => {
    await publish({ title: "Target", slug: "target", body: COMMUTING });
    const sourceId = await publish({
      title: "Source",
      slug: "source",
      body: "x",
      doc: docWithLinks(
        "/content/target",
        "/content/missing-page",
        "http://127.0.0.1:80/secret",
        "https://localhost/internal",
      ),
    });
    const result = await runLinkCheck();
    expect(result.checked).toBe(4);
    expect(result.broken).toBe(1);

    const broken = await listBrokenLinks(admin);
    expect(broken).toHaveLength(1);
    expect(broken[0]).toMatchObject({ url: "/content/missing-page", kind: "internal" });
    expect(broken[0]!.posts.map((p) => p.id)).toEqual([sourceId]);
    await expect(listBrokenLinks(moderator)).rejects.toMatchObject({ code: "FORBIDDEN" });

    const report = await getHealthReport(admin);
    expect(report.rows.find((r) => r.id === sourceId)!.issues.map((i) => i.code)).toContain("broken-links");

    // Creating the missing page fixes the link; the next check clears it.
    await publish({ title: "Missing page", slug: "missing-page", body: COMMUTING });
    expect((await runLinkCheck()).broken).toBe(0);
    expect(await listBrokenLinks(admin)).toHaveLength(0);
  });

  it("treats a link that goes through a redirect as working", async () => {
    await publish({ title: "Target", slug: "target", body: COMMUTING });
    await saveRedirect(admin, { from: "/content/old-name", to: "/content/target", type: 301, enabled: true });
    await publish({ title: "Linker", slug: "linker", body: "x", doc: docWithLinks("/content/old-name") });
    expect((await runLinkCheck()).broken).toBe(0);
  });
});
