import sharp from "sharp";
import { beforeEach, describe, expect, it } from "vitest";
import { AuditLogs } from "@/modules/audit";
import { ensureAuthorForUser, getPublicAuthorBySlug, Authors } from "@/modules/authors";
import { createCategory } from "@/modules/categories";
import {
  applyTransition,
  createPost,
  getAdjacentPosts,
  getPublicAuthorCounts,
  getPublicCategoryCounts,
  getRelatedPosts,
  listPublicPosts,
  listPublicPostsByIds,
  registerPostJobs,
  searchPublicPosts,
  updatePost,
  getPostForEditor,
} from "@/modules/posts";
import type { Actor } from "@/modules/rbac";
import { invalidateSettingsCache } from "@/modules/settings";
import { deleteMedia, uploadMedia } from "@/modules/media";
import { createTag, getTagBySlug } from "@/modules/tags";
import {
  applyThemePreset,
  getDraftTheme,
  getPublishedTheme,
  getThemeAdminState,
  isMediaUsedByTheme,
  blankSection,
  presetConfig,
  publishTheme,
  rollbackTheme,
  saveThemeDraft,
  Themes,
} from "@/modules/themes";
import { resetDatabases } from "../support/db";
import { makeActor, setupRbac } from "../support/factories";

const forbidden = { code: "FORBIDDEN" };

async function writer(role = "author"): Promise<Actor> {
  const { user, actor } = await makeActor(role);
  const author = await ensureAuthorForUser(user.id);
  return { ...actor, authorId: author.id };
}

describe("theme service", () => {
  beforeEach(async () => {
    await resetDatabases();
    await setupRbac();
  });

  it("serves the default preset until something is published", async () => {
    expect((await getPublishedTheme()).preset).toBe("minimal-editorial");
  });

  it("keeps drafts private to editors and out of the live site until published", async () => {
    const admin = await writer("admin");
    const author = await writer("author");
    await expect(getThemeAdminState(author)).rejects.toMatchObject(forbidden);
    await expect(saveThemeDraft(author, presetConfig("tech-blog"))).rejects.toMatchObject(forbidden);
    await expect(publishTheme(author)).rejects.toMatchObject(forbidden);

    const draft = { ...presetConfig("tech-blog"), site: { name: "Draft site", description: "" } };
    await saveThemeDraft(admin, draft);
    expect((await getPublishedTheme()).site.name).toBe("Blog");
    expect((await getDraftTheme(admin)).site.name).toBe("Draft site");
    expect((await getThemeAdminState(admin)).hasUnpublishedChanges).toBe(true);

    await publishTheme(admin);
    expect((await getPublishedTheme()).site.name).toBe("Draft site");
    expect(await AuditLogs().countDocuments({ action: "theme.published" })).toBe(1);
  });

  it("rejects invalid configs and unknown category references", async () => {
    const admin = await writer("admin");
    const bad = presetConfig("docs");
    bad.tokens.primary = "red";
    await expect(saveThemeDraft(admin, bad)).rejects.toThrow();

    const withCategory = presetConfig("docs");
    withCategory.homepage.sections[0]!.categoryId = "a".repeat(24);
    await expect(saveThemeDraft(admin, withCategory)).rejects.toMatchObject({ code: "VALIDATION" });
  });

  it("applies presets to the draft keeping the identity, and rolls back as a new version", async () => {
    const admin = await writer("admin");
    await saveThemeDraft(admin, { ...presetConfig("personal"), site: { name: "Mine", description: "d" } });
    await applyThemePreset(admin, { preset: "news-portal" });
    const draft = await getDraftTheme(admin);
    expect(draft).toMatchObject({ preset: "news-portal", site: { name: "Mine" } });

    await publishTheme(admin); // v1: news portal
    await saveThemeDraft(admin, { ...draft, tokens: { ...draft.tokens, primary: "#112233" } });
    await publishTheme(admin); // v2
    expect((await getPublishedTheme()).tokens.primary).toBe("#112233");

    await rollbackTheme(admin, { version: 1 });
    const state = await getThemeAdminState(admin);
    expect(state.version).toBe(3);
    expect(state.published.tokens.primary).toBe(draft.tokens.primary);
    expect(state.versions.map((v) => v.version)).toEqual([3, 2, 1]);
    await expect(rollbackTheme(admin, { version: 99 })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  async function logoImage(admin: Actor, width = 600, height = 200) {
    const bytes = await sharp({ create: { width, height, channels: 4, background: "#00000000" } })
      .png()
      .toBuffer();
    return uploadMedia(admin, { bytes: new Uint8Array(bytes), name: "logo.png" });
  }

  it("keeps a library logo with its real size, through presets, and protects it from deletion", async () => {
    const admin = await writer("admin");
    const media = await logoImage(admin);
    const config = presetConfig("tech-blog");
    // The size sent by the client is ignored: the library is the source of truth.
    config.branding.logo = { mediaId: media.id, width: 1, height: 1 };
    const saved = await saveThemeDraft(admin, config);
    expect(saved.branding.logo).toEqual({ mediaId: media.id, width: 600, height: 200 });

    await applyThemePreset(admin, { preset: "midnight" });
    const draft = await getDraftTheme(admin);
    expect(draft.preset).toBe("midnight");
    expect(draft.branding.logo?.mediaId).toBe(media.id);

    expect(await isMediaUsedByTheme(media.id)).toBe(true);
    await expect(deleteMedia(admin, media.id, 0, true)).rejects.toMatchObject({ code: "CONFLICT" });

    const missing = presetConfig("docs");
    missing.branding.logoDark = { mediaId: "b".repeat(24), width: 10, height: 10 };
    await expect(saveThemeDraft(admin, missing)).rejects.toMatchObject({
      code: "VALIDATION",
      fieldErrors: { "branding.logoDark": ["Choose another image."] },
    });
  });

  it("restoring an old version drops a logo whose image was deleted since", async () => {
    const admin = await writer("admin");
    const media = await logoImage(admin);
    const withLogo = presetConfig("docs");
    withLogo.branding.logo = { mediaId: media.id, width: 600, height: 200 };
    await saveThemeDraft(admin, withLogo);
    await publishTheme(admin); // v1 with the logo
    await saveThemeDraft(admin, presetConfig("docs"));
    await publishTheme(admin); // v2 without
    expect(await isMediaUsedByTheme(media.id)).toBe(false);
    await deleteMedia(admin, media.id, 0, false);

    await rollbackTheme(admin, { version: 1 });
    expect((await getPublishedTheme()).branding.logo).toBeNull();
  });

  it("stores only chosen colours and refuses unreadable ones", async () => {
    const admin = await writer("admin");
    const config = presetConfig("tech-blog");
    config.colors.dark.headerBg = "#101820";
    const saved = await saveThemeDraft(admin, config);
    expect(saved.colors.dark).toMatchObject({ headerBg: "#101820", text: null });

    const unreadable = presetConfig("tech-blog");
    unreadable.colors.light.text = "#dddddd";
    await expect(saveThemeDraft(admin, unreadable)).rejects.toThrow(/too hard to read/);
    expect((await getDraftTheme(admin)).colors.dark.headerBg).toBe("#101820");
  });

  it("stores dropdown menus, the header button and the announcement, and presets keep them", async () => {
    const admin = await writer("admin");
    const config = presetConfig("tech-blog");
    config.navigation = [
      { label: "Stories", href: "/content", children: [] },
      { label: "About", href: "", children: [{ label: "Team", href: "/team" }] },
    ];
    config.header.cta = { enabled: true, label: "Subscribe", href: "/subscribe" };
    config.header.announcement = { enabled: true, text: "New series", linkLabel: "", href: "", dismissible: true };
    await saveThemeDraft(admin, config);
    await applyThemePreset(admin, { preset: "personal" });
    const draft = await getDraftTheme(admin);
    expect(draft.preset).toBe("personal");
    expect(draft.navigation).toEqual(config.navigation);
    expect(draft.header).toMatchObject({ variant: "minimal", cta: config.header.cta });
    expect(draft.header.announcement.text).toBe("New series");

    const broken = structuredClone(config);
    broken.navigation[1]!.children = [];
    await expect(saveThemeDraft(admin, broken)).rejects.toThrow(/sub-links for a dropdown/);
  });

  it("stores footer columns and social links, keeps them through presets and refuses foreign addresses", async () => {
    const admin = await writer("admin");
    const config = presetConfig("docs");
    config.footer = {
      ...config.footer,
      layout: "columns",
      about: "Field notes on herons.",
      showLogo: true,
      columns: [{ heading: "Read", links: [{ label: "All posts", href: "/content" }] }],
      social: [
        { network: "instagram", url: "https://instagram.com/herons" },
        { network: "email", url: "hello@example.com" },
      ],
    };
    await saveThemeDraft(admin, config);
    await applyThemePreset(admin, { preset: "news-portal" });
    expect((await getDraftTheme(admin)).footer).toEqual(config.footer);

    const foreign = structuredClone(config);
    foreign.footer.social = [{ network: "instagram", url: "https://instagram.example.net/herons" }];
    await expect(saveThemeDraft(admin, foreign)).rejects.toThrow(/Instagram address/);
  });

  it("stores homepage sections with a background image and category choices, and protects the image", async () => {
    const admin = await writer("admin");
    const media = await logoImage(admin, 1600, 900);
    const cat = await createCategory(admin, { name: "Birds" });
    const config = presetConfig("docs");
    const text = blankSection("text", "intro", { heading: "Welcome", text: "Field notes." });
    text.style = { ...text.style, background: "image", image: { mediaId: media.id, width: 1, height: 1 } };
    config.homepage.sections = [text, blankSection("category-grid", "cats", { categoryIds: [cat.id] })];
    const saved = await saveThemeDraft(admin, config);
    expect(saved.homepage.sections[0]!.style.image).toEqual({ mediaId: media.id, width: 1600, height: 900 });
    expect(await isMediaUsedByTheme(media.id)).toBe(true);
    await expect(deleteMedia(admin, media.id, 0, true)).rejects.toMatchObject({ code: "CONFLICT" });

    const missing = structuredClone(config);
    missing.homepage.sections[1]!.categoryIds = ["b".repeat(24)];
    await expect(saveThemeDraft(admin, missing)).rejects.toThrow(/category that doesn't exist/);
  });

  it("falls back to the default when stored data is invalid", async () => {
    await Themes().create({ key: "site", published: { preset: "nope" }, version: 1 });
    expect((await getPublishedTheme()).preset).toBe("minimal-editorial");
  });
});

describe("public site queries", () => {
  beforeEach(async () => {
    await resetDatabases();
    await setupRbac();
    invalidateSettingsCache();
    registerPostJobs();
  });

  async function publish(author: Actor, moderator: Actor, over: Record<string, unknown> = {}) {
    const { id } = await createPost(author, { title: "Post", body: "Some body text.", ...over });
    await applyTransition(author, { id, action: "submit" });
    await applyTransition(moderator, { id, action: "approve" });
    await applyTransition(author, { id, action: "publish" });
    return id;
  }

  it("searches title, excerpt and body of public copies only", async () => {
    const author = await writer();
    const mod = await writer("moderator");
    const live = await publish(author, mod, {
      title: "Falcon watching",
      body: "Peregrine falcons nest on tall towers.",
    });
    const hidden = await publish(author, mod, { title: "Unlisted falcon", body: "falcon", visibility: "unlisted" });
    await createPost(author, { title: "Draft falcon", body: "falcon draft" });
    const archived = await publish(author, mod, { title: "Archived falcon", body: "falcon" });
    await applyTransition(author, { id: archived, action: "archive" });

    const byTitle = await searchPublicPosts("falcon");
    expect(byTitle.map((p) => p.id)).toEqual([live]);
    expect(hidden).toBeTruthy();
    expect((await searchPublicPosts("towers")).map((p) => p.id)).toEqual([live]);
    expect(await searchPublicPosts("a")).toEqual([]);
    expect(await searchPublicPosts("zzzznothing")).toEqual([]);
  });

  it("does not search unpublished edits of a published post", async () => {
    const author = await writer();
    const mod = await writer("moderator");
    const id = await publish(author, mod, { title: "Stable", body: "original wording" });
    const view = await getPostForEditor(author, id);
    await updatePost(author, {
      id,
      baseVersion: view.version,
      title: "Stable",
      slug: view.slug,
      body: "secretdraftword",
      tagIds: [],
      categoryId: null,
      visibility: "public",
      seo: view.seo,
      source: view.source,
    });
    expect(await searchPublicPosts("secretdraftword")).toEqual([]);
    expect((await searchPublicPosts("original")).map((p) => p.id)).toEqual([id]);
  });

  it("finds related posts by shared tags and category, newest tie-break, never itself", async () => {
    const author = await writer();
    const mod = await writer("moderator");
    const admin = await writer("admin");
    const tagA = await createTag(admin, { name: "Alpha" });
    const tagB = await createTag(admin, { name: "Beta" });
    const main = await publish(author, mod, { title: "Main", tagIds: [tagA.id, tagB.id] });
    const both = await publish(author, mod, { title: "Both tags", tagIds: [tagA.id, tagB.id] });
    const one = await publish(author, mod, { title: "One tag", tagIds: [tagA.id] });
    await publish(author, mod, { title: "Unrelated" });
    const related = await getRelatedPosts(main, 5);
    expect(related.map((p) => p.id)).toEqual([both, one]);
    expect(await getRelatedPosts(main, 1)).toHaveLength(1);
  });

  it("finds previous and next posts within the category", async () => {
    const author = await writer();
    const mod = await writer("moderator");
    const admin = await writer("admin");
    const cat = await createCategory(admin, { name: "Tech" });
    const a = await publish(author, mod, { title: "A", categoryId: cat.id });
    const b = await publish(author, mod, { title: "B", categoryId: cat.id });
    const c = await publish(author, mod, { title: "C", categoryId: cat.id });
    await publish(author, mod, { title: "Other category" });
    const adj = await getAdjacentPosts(b);
    expect(adj.previous?.id).toBe(a);
    expect(adj.next?.id).toBe(c);
    expect((await getAdjacentPosts(a)).previous).toBeNull();
  });

  it("counts only listed public posts per category and author", async () => {
    const author = await writer();
    const mod = await writer("moderator");
    const admin = await writer("admin");
    const cat = await createCategory(admin, { name: "Tech" });
    await publish(author, mod, { categoryId: cat.id });
    await publish(author, mod, { categoryId: cat.id, visibility: "unlisted" });
    await createPost(author, { title: "Draft", categoryId: cat.id });
    expect((await getPublicCategoryCounts()).get(cat.id)).toBe(1);
    expect([...(await getPublicAuthorCounts()).values()]).toEqual([1]);
  });

  it("lists posts as summaries carrying only the opening of the body", async () => {
    const author = await writer();
    const mod = await writer("moderator");
    const filler = "word ".repeat(200);
    await publish(author, mod, {
      body: `The story opens here.\n\n${filler}\n\nAn ending that must not travel in lists.`,
    });
    const [post] = await listPublicPosts();
    expect(post).toBeDefined();
    expect(post!.snippet.startsWith("The story opens here. word word")).toBe(true);
    expect(post!.snippet.endsWith("…")).toBe(true);
    expect(post!.snippet.length).toBeLessThanOrEqual(241);
    expect(JSON.stringify(post)).not.toContain("must not travel");
    expect(post).not.toHaveProperty("doc");
  });

  it("never gives a card the text of a members-only post", async () => {
    const author = await writer();
    const mod = await writer("moderator");
    const open = await publish(author, mod, { body: "Free to read." });
    const members = await publish(author, mod, { body: "Paid words.", visibility: "members" });
    const cards = await listPublicPostsByIds([open, members]);
    expect(cards.map((c) => [c.id, c.snippet])).toEqual([
      [open, "Free to read."],
      [members, ""],
    ]);
  });

  it("exposes public author data without account details and hides suspended authors", async () => {
    const author = await writer();
    const doc = await Authors().findById(author.authorId).lean<{ slug: string }>();
    const publicAuthor = await getPublicAuthorBySlug(doc!.slug);
    expect(publicAuthor).toMatchObject({ slug: doc!.slug });
    expect(publicAuthor).not.toHaveProperty("userId");
    expect(publicAuthor).not.toHaveProperty("status");
    await Authors().updateOne({ _id: author.authorId }, { $set: { status: "suspended" } });
    expect(await getPublicAuthorBySlug(doc!.slug)).toBeNull();
  });

  it("looks tags up by slug", async () => {
    const admin = await writer("admin");
    const tag = await createTag(admin, { name: "Space Travel" });
    expect((await getTagBySlug(tag.slug))?.id).toBe(tag.id);
    expect(await getTagBySlug("nope")).toBeNull();
    expect(await getTagBySlug("../etc")).toBeNull();
  });
});
