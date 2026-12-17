import sharp from "sharp";
import { beforeEach, describe, expect, it } from "vitest";
import { ensureAuthorForUser } from "@/modules/authors";
import {
  deleteMedia,
  findUsableMediaIds,
  listMedia,
  readMediaVariant,
  updateMedia,
  uploadMedia,
} from "@/modules/media";
import {
  applyTransition,
  countPostsUsingMedia,
  createPost,
  listPublicPosts,
  getMediaUsage,
  listUsedMediaIds,
  updatePost,
} from "@/modules/posts";
import type { Actor } from "@/modules/rbac";
import { resetDatabases } from "../support/db";
import { makeActor, setupRbac } from "../support/factories";

const forbidden = { code: "FORBIDDEN" };

async function writer(role = "author"): Promise<Actor> {
  const { user, actor } = await makeActor(role);
  const author = await ensureAuthorForUser(user.id);
  return { ...actor, authorId: author.id };
}

async function png(width = 1200, height = 800, color = "#3366cc"): Promise<Uint8Array> {
  const buf = await sharp({ create: { width, height, channels: 3, background: color } })
    .png()
    .toBuffer();
  return new Uint8Array(buf);
}

const docWith = (mediaId: string) => ({
  type: "doc",
  content: [
    { type: "paragraph", content: [{ type: "text", text: "Body" }] },
    { type: "image", attrs: { mediaId, alt: "A blue rectangle", width: 1200, height: 800 } },
  ],
});

describe("media uploads", () => {
  beforeEach(async () => {
    await resetDatabases();
    await setupRbac();
  });

  it("stores resized WebP variants and serves the nearest one", async () => {
    const author = await writer();
    const media = await uploadMedia(author, { bytes: await png(), name: "../../etc/photo.png" });
    expect(media).toMatchObject({ width: 1200, height: 800, originalName: "photo.png", mime: "image/png" });

    const small = await readMediaVariant(media.id, 300);
    const medium = await readMediaVariant(media.id, 900);
    const huge = await readMediaVariant(media.id, 9000);
    expect(small?.contentType).toBe("image/webp");
    expect((await sharp(small!.bytes).metadata()).width).toBe(480);
    expect((await sharp(medium!.bytes).metadata()).width).toBe(960);
    expect((await sharp(huge!.bytes).metadata()).width).toBe(1200);
  });

  it("strips metadata from stored images", async () => {
    const author = await writer();
    const withExif = await sharp(await png(600, 400))
      .withExif({ IFD0: { Copyright: "secret-owner" } })
      .jpeg()
      .toBuffer();
    const media = await uploadMedia(author, { bytes: new Uint8Array(withExif), name: "a.jpg" });
    const stored = await readMediaVariant(media.id, 600);
    expect(Buffer.from(stored!.bytes).includes("secret-owner")).toBe(false);
    expect((await sharp(stored!.bytes).metadata()).exif).toBeUndefined();
  });

  it("rejects files that are not images, whatever they are called", async () => {
    const author = await writer();
    const text = new TextEncoder().encode("<html><script>alert(1)</script></html>");
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    const fakePng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5, 6, 7, 8]);
    for (const [bytes, name] of [
      [text, "page.png"],
      [svg, "logo.svg"],
      [svg, "logo.png"],
      [fakePng, "broken.png"],
      [new Uint8Array(0), "empty.png"],
    ] as const) {
      await expect(uploadMedia(author, { bytes, name })).rejects.toMatchObject({ code: "VALIDATION" });
    }
    expect((await listMedia(author, {})).items).toHaveLength(0);
  });

  it("rejects oversized uploads and decompression bombs", async () => {
    const author = await writer();
    const big = new Uint8Array(4 * 1024 * 1024 + 1);
    big.set([0xff, 0xd8, 0xff]);
    await expect(uploadMedia(author, { bytes: big, name: "big.jpg" })).rejects.toMatchObject({
      code: "PAYLOAD_TOO_LARGE",
    });
    const bomb = new Uint8Array(
      await sharp({ create: { width: 9000, height: 9000, channels: 3, background: "#fff" } })
        .png({ compressionLevel: 9 })
        .toBuffer(),
    );
    await expect(uploadMedia(author, { bytes: bomb, name: "bomb.png" })).rejects.toMatchObject({ code: "VALIDATION" });
  });

  it("requires the upload permission", async () => {
    const reader = (await makeActor("user")).actor;
    await expect(uploadMedia(reader, { bytes: await png(100, 100), name: "x.png" })).rejects.toMatchObject(forbidden);
  });

  it("does not store the same image twice for one user", async () => {
    const author = await writer();
    const bytes = await png(300, 200);
    const a = await uploadMedia(author, { bytes, name: "one.png" });
    const b = await uploadMedia(author, { bytes, name: "two.png" });
    expect(b.id).toBe(a.id);
    expect((await listMedia(author, {})).items).toHaveLength(1);
  });
});

describe("media library permissions", () => {
  beforeEach(async () => {
    await resetDatabases();
    await setupRbac();
  });

  it("shows authors only their own images; admins see all", async () => {
    const a = await writer();
    const b = await writer();
    const admin = await writer("admin");
    const mine = await uploadMedia(a, { bytes: await png(300, 200, "#111111"), name: "a.png" });
    await uploadMedia(b, { bytes: await png(300, 200, "#222222"), name: "b.png" });
    expect((await listMedia(a, {})).items.map((m) => m.id)).toEqual([mine.id]);
    expect((await listMedia(admin, {})).items).toHaveLength(2);
    await expect(listMedia((await makeActor("user")).actor, {})).rejects.toMatchObject(forbidden);
  });

  it("lets only the owner or a library manager edit; others see not found", async () => {
    const a = await writer();
    const b = await writer();
    const admin = await writer("admin");
    const media = await uploadMedia(a, { bytes: await png(300, 200), name: "a.png" });
    const edit = { id: media.id, alt: "Alt", caption: "", title: "", credit: "", tags: ["Sky", "sky"] };
    await expect(updateMedia(b, edit)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect((await updateMedia(a, edit)).tags).toEqual(["sky"]);
    expect((await updateMedia(admin, { ...edit, alt: "Admin alt" })).alt).toBe("Admin alt");
    await expect(deleteMedia(b, media.id, 0)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("finds images by text", async () => {
    const a = await writer();
    const m = await uploadMedia(a, { bytes: await png(300, 200), name: "heron.png" });
    await updateMedia(a, { id: m.id, alt: "A grey heron wading", caption: "", title: "", credit: "", tags: [] });
    expect((await listMedia(a, { q: "heron" })).items).toHaveLength(1);
    expect((await listMedia(a, { q: "walrus" })).items).toHaveLength(0);
  });
});

describe("media in posts", () => {
  beforeEach(async () => {
    await resetDatabases();
    await setupRbac();
  });

  it("rejects posts that reference a missing image", async () => {
    const author = await writer();
    await expect(
      createPost(author, { title: "Ghost image", body: "", doc: docWith("a".repeat(24)) }),
    ).rejects.toMatchObject({ code: "VALIDATION" });
  });

  it("tracks usage, blocks deleting used images and allows deleting unused ones", async () => {
    const author = await writer();
    const media = await uploadMedia(author, { bytes: await png(300, 200), name: "a.png" });
    const spare = await uploadMedia(author, { bytes: await png(300, 200, "#abcdef"), name: "b.png" });
    const created = await createPost(author, { title: "With picture", body: "", doc: docWith(media.id) });

    expect(await countPostsUsingMedia(media.id)).toBe(1);
    expect((await getMediaUsage([media.id, spare.id])).get(media.id)).toBe(1);
    expect(await listUsedMediaIds()).toEqual([media.id]);
    expect((await listMedia(author, {}, { excludeIds: await listUsedMediaIds() })).items.map((m) => m.id)).toEqual([
      spare.id,
    ]);

    await expect(deleteMedia(author, media.id, await countPostsUsingMedia(media.id))).rejects.toMatchObject({
      code: "CONFLICT",
    });

    // Removing the image from the post frees it.
    const editor = await import("@/modules/posts").then((m) => m.getPostForEditor(author, created.id));
    await updatePost(author, {
      id: created.id,
      baseVersion: editor.version,
      title: "With picture",
      doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Body" }] }] },
    } as never);
    expect(await countPostsUsingMedia(media.id)).toBe(0);
    await deleteMedia(author, media.id, 0);
    expect((await findUsableMediaIds([media.id])).size).toBe(0);
    expect(await readMediaVariant(media.id, 480)).toBeNull();
  });

  it("uses a cover image for public listings and protects it from deletion", async () => {
    const author = await writer("admin");
    const media = await uploadMedia(author, { bytes: await png(1000, 500), name: "cover.png" });
    await updateMedia(author, { id: media.id, alt: "Cover alt", caption: "", title: "", credit: "", tags: [] });
    const created = await createPost(author, { title: "Covered", body: "Text", featuredMediaId: media.id });
    await expect(
      createPost(author, { title: "Bad cover", body: "Text", featuredMediaId: "b".repeat(24) }),
    ).rejects.toMatchObject({ code: "VALIDATION" });

    await applyTransition(author, { id: created.id, action: "publish" });
    const [post] = (await listPublicPosts({ limit: 5 }, new Date(Date.now() + 1000))) as { featuredImage: unknown }[];
    expect(post?.featuredImage).toEqual({ id: media.id, alt: "Cover alt", width: 1000, height: 500 });
    expect(await countPostsUsingMedia(media.id)).toBe(1);
    expect((await getMediaUsage([media.id])).get(media.id)).toBe(1);
    expect(await listUsedMediaIds()).toContain(media.id);
    await expect(deleteMedia(author, media.id, 1)).rejects.toMatchObject({ code: "CONFLICT" });
  });
});
