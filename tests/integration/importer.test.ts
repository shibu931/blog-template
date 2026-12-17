import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuditLogs } from "@/modules/audit";
import { ensureAuthorForUser } from "@/modules/authors";
import { createCategory, getCategoryTree, flattenTree } from "@/modules/categories";
import {
  compareImportWithDraft,
  createDraftFromImport,
  deleteSource,
  detectSource,
  getImport,
  getRawExtraction,
  ImportRecords,
  listImports,
  listSources,
  retryImport,
  runImport,
  saveSource,
  setAdapterFactoryForTests,
  suggestCategory,
} from "@/modules/importer";
import type { RetrievalOutcome } from "@/modules/importer/adapters/types";
import { analyzePost } from "@/modules/moderation";
import { createPost, getPostForEditor, Posts, updatePost } from "@/modules/posts";
import { createTag, Tags } from "@/modules/tags";
import type { Actor } from "@/modules/rbac";
import { invalidateSettingsCache } from "@/modules/settings";
import { resetDatabases } from "../support/db";
import { makeActor, setupRbac } from "../support/factories";
import { FOR_SALE_PAGE, NORMAL_STORY, STORY_PARAGRAPHS } from "../support/importer-pages";

vi.setConfig({ testTimeout: 60_000 });

const SNAP = "https://web.archive.org/web/20150601000000/http://velvetnights.example/stories/the-lake-house-part-1/";
let calls: string[] = [];
let next: (url: string) => RetrievalOutcome;

const ok = (html: string): RetrievalOutcome => ({
  ok: true,
  retrieval: { html, httpStatus: 200, finalUrl: "x", chain: [], bytes: html.length },
});

describe("story importer", () => {
  let superAdmin: Actor;
  let admin: Actor;
  let moderator: Actor;
  let author: Actor;

  beforeEach(async () => {
    await resetDatabases();
    await setupRbac();
    invalidateSettingsCache();
    superAdmin = (await makeActor("super_admin")).actor;
    admin = (await makeActor("admin")).actor;
    moderator = (await makeActor("moderator")).actor;
    author = (await makeActor("author")).actor;
    calls = [];
    next = () => ok(NORMAL_STORY);
    setAdapterFactoryForTests((source) => ({
      kind: source.kind,
      retrieve: async (s) => {
        calls.push(s.fetchUrl);
        return next(s.fetchUrl);
      },
    }));
  });

  it("is available to the Super Admin only, on every entry point", async () => {
    for (const actor of [admin, moderator, author]) {
      await expect(runImport(actor, { url: SNAP })).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(detectSource(actor, SNAP)).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(listImports(actor)).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(getImport(actor, "0".repeat(24))).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(getRawExtraction(actor, "0".repeat(24))).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(retryImport(actor, "0".repeat(24))).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(listSources(actor)).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(saveSource(actor, { name: "x", domain: "x.example" })).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(deleteSource(actor, "0".repeat(24))).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(createDraftFromImport(actor, { id: "0".repeat(24), title: "x" })).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
      await expect(compareImportWithDraft(actor, "0".repeat(24))).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
    expect(calls).toEqual([]); // nothing was fetched for anyone unauthorized
  });

  it("imports a Wayback snapshot into a review record, never a post", async () => {
    const res = await runImport(superAdmin, { url: SNAP });
    expect(res.status).toBe("extracted");
    expect(res.source).toMatchObject({
      kind: "wayback",
      snapshotTimestamp: "20150601000000",
      originalHost: "velvetnights.example",
    });
    expect(calls).toEqual([
      "https://web.archive.org/web/20150601000000id_/http://velvetnights.example/stories/the-lake-house-part-1/",
    ]);
    expect(res.metadata?.title).toBe("The Lake House - Part 1");
    expect(res.metadata?.partNumber).toBe(1);
    expect(res.stats.paragraphs).toBe(STORY_PARAGRAPHS.length);
    expect(res.rights.status).toBe("unverified");
    expect(await Posts().countDocuments()).toBe(0);

    const raw = await getRawExtraction(superAdmin, res.id);
    expect(raw?.text).toBe(STORY_PARAGRAPHS.join("\n\n"));
    expect(await AuditLogs().countDocuments({ action: "importer.run" })).toBe(1);
  });

  it("reuses a recent copy instead of fetching again, and refreshes on retry", async () => {
    const first = await runImport(superAdmin, { url: SNAP });
    const second = await runImport(superAdmin, { url: SNAP });
    expect(second.fromCache).toBe(true);
    expect(calls).toHaveLength(1);
    // The repeat import of the same address is flagged.
    expect(second.duplicates.some((d) => d.level === "url" && d.importId === first.id)).toBe(true);

    const retried = await retryImport(superAdmin, first.id);
    expect(retried.id).toBe(first.id);
    expect(retried.attempts).toBe(2);
    expect(calls).toHaveLength(2);
  });

  it("records failures with readable reasons and offers alternatives without choosing them", async () => {
    next = () => ({
      ok: false,
      problem: {
        code: "snapshot_changed",
        message: "Different capture.",
        alternatives: [
          {
            url: "https://web.archive.org/web/20160101000000/http://velvetnights.example/stories/the-lake-house-part-1/",
            timestamp: "20160101000000",
          },
        ],
      },
    });
    const choice = await runImport(superAdmin, { url: SNAP });
    expect(choice.status).toBe("needs_choice");
    expect(choice.alternatives).toHaveLength(1);
    expect(calls).toHaveLength(1);

    next = () => ok(FOR_SALE_PAGE);
    const parked = await runImport(superAdmin, { url: SNAP, refresh: true });
    expect(parked.status).toBe("failed");
    expect(parked.pageKind).toBe("for_sale");
    expect(parked.error).toMatch(/for-sale|parked/i);

    const history = await listImports(superAdmin, { status: "failed" });
    expect(history.items.map((i) => i.id)).toEqual([parked.id]);
  });

  it("detects stories that already exist in the CMS", async () => {
    const writer = await makeActor("admin");
    const a = await ensureAuthorForUser(writer.user.id);
    const existing = await createPost(
      { ...writer.actor, authorId: a.id },
      { title: "Lake house reunion", body: STORY_PARAGRAPHS.join("\n\n") },
    );
    await analyzePost(existing.id);
    const res = await runImport(superAdmin, { url: SNAP });
    const match = res.duplicates.find((d) => d.postId === existing.id);
    expect(match?.level).toMatch(/exact|normalized/);
    expect(match?.title).toBe("Lake house reunion");
    // Nothing was changed or removed.
    expect(await Posts().countDocuments({ deletedAt: null })).toBe(1);
  });

  it("only fetches live sites the Super Admin authorized", async () => {
    await expect(runImport(superAdmin, { url: "https://velvetnights.example/stories/x" })).rejects.toMatchObject({
      code: "VALIDATION",
    });
    const src = await saveSource(superAdmin, {
      name: "Velvet Nights",
      domain: "velvetnights.example",
      allowLive: false,
    });
    await expect(runImport(superAdmin, { url: "https://velvetnights.example/stories/x" })).rejects.toMatchObject({
      code: "VALIDATION",
    });
    await saveSource(
      superAdmin,
      {
        name: "Velvet Nights",
        domain: "velvetnights.example",
        allowLive: true,
        rightsHolder: "Former owner",
        permissionReference: "Email 2026-11-30",
      },
      src.id,
    );
    const res = await runImport(superAdmin, { url: "https://www.velvetnights.example/stories/x" });
    expect(res.source?.kind).toBe("live");
    expect(res.source?.sourceName).toBe("Velvet Nights");
    expect(res.rights).toMatchObject({ status: "unverified", holder: "Former owner", reference: "Email 2026-11-30" });
    for (const bad of ["http://127.0.0.1/x", "ftp://velvetnights.example/x", "http://velvetnights.example:8080/x"]) {
      await expect(runImport(superAdmin, { url: bad })).rejects.toMatchObject({ code: "VALIDATION" });
    }
  });

  it("validates source profiles", async () => {
    await expect(
      saveSource(superAdmin, { name: "Bad", domain: "bad.example", contentSelectors: ["div[["] }),
    ).rejects.toMatchObject({ code: "VALIDATION" });
    await saveSource(superAdmin, { name: "One", domain: "one.example" });
    await expect(saveSource(superAdmin, { name: "Two", domain: "one.example" })).rejects.toMatchObject({
      code: "CONFLICT",
    });
    expect((await listSources(superAdmin)).map((s) => s.domain)).toEqual(["one.example"]);
    expect(await AuditLogs().countDocuments({ action: "importer.source.create" })).toBe(1);
  });

  it("re-extracts on retry within the same record until a draft exists", async () => {
    const res = await runImport(superAdmin, { url: SNAP });
    const before = await getRawExtraction(superAdmin, res.id);
    next = () => ok(NORMAL_STORY.replace("The rain had not stopped", "The snow had not stopped"));
    await retryImport(superAdmin, res.id);
    // Before a draft exists, a retry replaces the extraction (the source may have been fixed or re-archived).
    const after = await getRawExtraction(superAdmin, res.id);
    expect(after?.text).toContain("The snow had not stopped");
    expect(before?.text).toContain("The rain had not stopped");
    expect(await ImportRecords().countDocuments()).toBe(1);
  });

  it("creates one unpublished draft with the extracted text unchanged", async () => {
    await ensureAuthorForUser(superAdmin.userId);
    const romance = await createCategory(superAdmin, { name: "Romance" });
    await createCategory(superAdmin, { name: "Reunion", parentId: romance.id });
    await createTag(superAdmin, { name: "Romance" });
    const res = await runImport(superAdmin, { url: SNAP });
    const raw = await getRawExtraction(superAdmin, res.id);
    const categories = flattenTree(await getCategoryTree());
    const suggested = suggestCategory(res.metadata, categories);
    expect(suggested?.breadcrumb).toEqual(["Romance", "Reunion"]);

    const draft = await createDraftFromImport(superAdmin, {
      id: res.id,
      title: "The Lake House (Part 1)",
      categoryId: suggested!.id,
      tags: ["romance", "second chances", "Second Chances"],
      attribution: "Originally published by Velvet Rose on velvetnights.example.",
    });
    expect(draft.createdTags).toEqual(["second chances"]); // "romance" reused, case ignored; no duplicates
    expect(await Tags().countDocuments()).toBe(2);

    const post = await getPostForEditor(superAdmin, draft.postId);
    expect(post.status).toBe("draft");
    expect(post.live).toBeNull();
    expect(post.title).toBe("The Lake House (Part 1)");
    expect(post.categoryId).toBe(suggested!.id);
    expect(post.tags.map((t) => t.name).sort()).toEqual(["Romance", "second chances"]);
    expect(post.excerpt).toBe("Mara returns to the lake house after two years.");
    expect(post.source).toEqual({
      type: "imported",
      url: "http://velvetnights.example/stories/the-lake-house-part-1/",
      attribution: "Originally published by Velvet Rose on velvetnights.example.",
    });
    // Verbatim, adult vocabulary included: the stored document is the raw extraction.
    expect(post.doc).toEqual(raw!.doc);
    for (const p of STORY_PARAGRAPHS) expect(post.body.replace(/\s+/g, " ")).toContain(p.replace(/\s+/g, " "));

    const record = await getImport(superAdmin, res.id);
    expect(record.status).toBe("drafted");
    expect(record.postId).toBe(draft.postId);
    expect(await AuditLogs().countDocuments({ action: "importer.draft", targetId: res.id })).toBe(1);

    // Never twice from one import.
    await expect(createDraftFromImport(superAdmin, { id: res.id, title: "Again" })).rejects.toMatchObject({
      code: "CONFLICT",
    });
    expect(await Posts().countDocuments()).toBe(1);
  });

  it("refuses imports that are not ready and concurrent double submits", async () => {
    await ensureAuthorForUser(superAdmin.userId);
    next = () => ok(FOR_SALE_PAGE);
    const failed = await runImport(superAdmin, { url: SNAP });
    expect(failed.status).not.toBe("extracted");
    await expect(createDraftFromImport(superAdmin, { id: failed.id, title: "x" })).rejects.toMatchObject({
      code: "CONFLICT",
    });
    await expect(createDraftFromImport(superAdmin, { id: failed.id, title: "" })).rejects.toMatchObject({
      code: "VALIDATION",
    });

    next = () => ok(NORMAL_STORY);
    const res = await runImport(superAdmin, { url: SNAP, refresh: true });
    const results = await Promise.allSettled([
      createDraftFromImport(superAdmin, { id: res.id, title: "One" }),
      createDraftFromImport(superAdmin, { id: res.id, title: "Two" }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await Posts().countDocuments()).toBe(1);
  });

  it("releases the lock when the draft cannot be created", async () => {
    await ensureAuthorForUser(superAdmin.userId);
    const res = await runImport(superAdmin, { url: SNAP });
    await expect(
      createDraftFromImport(superAdmin, { id: res.id, title: "x", categoryId: "0".repeat(24) }),
    ).rejects.toBeTruthy();
    expect(await Posts().countDocuments()).toBe(0);
    const ok2 = await createDraftFromImport(superAdmin, { id: res.id, title: "x" });
    expect(ok2.postId).toMatch(/^[a-f0-9]{24}$/);
  });

  it("compares the raw extraction with the edited draft", async () => {
    await ensureAuthorForUser(superAdmin.userId);
    const res = await runImport(superAdmin, { url: SNAP });
    expect(await compareImportWithDraft(superAdmin, res.id)).toBeNull();
    const { postId } = await createDraftFromImport(superAdmin, { id: res.id, title: "The Lake House" });

    const same = await compareImportWithDraft(superAdmin, res.id);
    expect(same?.parts.every((p) => p.kind === "same")).toBe(true);
    expect(same?.draftWords).toBe(same?.rawWords);

    const post = await getPostForEditor(superAdmin, postId);
    const edited = JSON.parse(JSON.stringify(post.doc).replace("The rain had not stopped", "The rain never stopped"));
    await updatePost(superAdmin, { id: postId, baseVersion: post.version, title: post.title, doc: edited });

    const diff = await compareImportWithDraft(superAdmin, res.id);
    expect(diff?.granularity).toBe("word");
    expect(diff?.parts.filter((p) => p.kind === "removed").map((p) => p.value.trim())).toEqual(["had not"]);
    expect(diff?.parts.filter((p) => p.kind === "added").map((p) => p.value.trim())).toEqual(["never"]);
    // The raw extraction itself is untouched.
    expect((await getRawExtraction(superAdmin, res.id))?.text).toContain("The rain had not stopped");
  });
});
