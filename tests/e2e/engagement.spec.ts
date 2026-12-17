import sharp from "sharp";
import {
  E2E_ADMIN,
  E2E_MODERATOR,
  expect,
  newClient,
  signIn,
  signUp,
  test,
  uniqueUser,
  watchCspViolations,
  watchPageErrors,
} from "./helpers";

test("images in the library, posts and readers' comments, likes and bookmarks", async ({ browser }) => {
  test.setTimeout(240_000);
  const stamp = Date.now().toString(36);
  const title = `Marsh photos ${stamp}`;
  const slug = `marsh-photos-${stamp}`;
  const comment = `Lovely heron photo ${stamp}`;
  const png = await sharp({ create: { width: 1200, height: 800, channels: 3, background: "#3366cc" } })
    .png()
    .toBuffer();

  const { context: adminCtx, page: admin } = await newClient(browser);
  await signIn(admin, E2E_ADMIN.username, E2E_ADMIN.password, "/admin");

  // Upload: invalid files are refused with a message, a real image appears in the library.
  await admin.goto("/admin/media");
  const upload = admin.getByLabel("Upload images");
  await upload.setInputFiles({
    name: "notes.png",
    mimeType: "image/png",
    buffer: Buffer.from("<script>alert(1)</script>"),
  });
  await expect(admin.getByText(/notes\.png:.*(JPEG|read)/)).toBeVisible();
  await upload.setInputFiles({ name: `heron-${stamp}.png`, mimeType: "image/png", buffer: png });
  await admin.getByRole("button", { name: new RegExp(`Edit heron-${stamp}`) }).click();
  await admin.getByLabel("Alt text").fill(`A blue heron ${stamp}`);
  await admin.getByRole("button", { name: "Save details" }).click();
  await expect(admin.getByText("Saved")).toBeVisible();

  // A post with a cover image and an inline image.
  await admin.goto("/admin/posts/new");
  await admin.getByLabel("Title", { exact: true }).fill(title);
  await admin.getByRole("textbox", { name: "Post body" }).click();
  await admin.keyboard.type("Photos from the marsh.");
  await admin.getByRole("button", { name: "Choose image" }).click();
  await admin.getByRole("button", { name: new RegExp(`Insert A blue heron ${stamp}|Insert heron-${stamp}`) }).click();
  await admin.getByRole("button", { name: "Create draft" }).click();
  await expect(admin).toHaveURL(/\/admin\/posts\/[a-f0-9]{24}$/);

  await admin.getByRole("button", { name: "Image", exact: true }).click();
  await admin.getByRole("button", { name: new RegExp(`Insert A blue heron ${stamp}`) }).click();
  await admin.getByRole("button", { name: "Insert image" }).click();
  await admin.getByRole("button", { name: "Save changes" }).click();
  await expect(admin.getByText(/saved/i).first()).toBeVisible();
  await admin.getByRole("button", { name: "Publish now" }).click();
  await admin.getByRole("dialog").getByRole("button", { name: "Publish" }).click();
  await expect(admin.getByRole("link", { name: /View live post/ })).toBeVisible();

  // A used image cannot be deleted.
  await admin.goto("/admin/media");
  await admin.getByRole("button", { name: new RegExp(`Edit A blue heron ${stamp}`) }).click();
  await expect(admin.getByRole("button", { name: "Delete" })).toBeDisabled();

  // A new reader sees the images, comments (held for review) and likes.
  const { context: readerCtx, page: reader } = await newClient(browser);
  const violations = watchCspViolations(reader);
  const pageErrors = watchPageErrors(reader);
  await reader.goto(`/content/${slug}`);
  await expect(reader.getByRole("heading", { name: title, level: 1 })).toBeVisible();
  await expect(reader.getByRole("img", { name: `A blue heron ${stamp}` }).first()).toBeVisible();
  const loaded = await reader
    .getByRole("img", { name: `A blue heron ${stamp}` })
    .first()
    .evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0);
  expect(loaded).toBe(true);
  await expect(reader.getByRole("link", { name: "Sign in to like or save" })).toBeVisible();
  await expect(reader.getByRole("link", { name: "Sign in" }).first()).toBeVisible();

  const user = uniqueUser();
  await signUp(reader, user, `/content/${slug}`);
  await expect(reader).toHaveURL(new RegExp(`/content/${slug}$`));
  await reader.getByRole("button", { name: /^Like$|likes?$/ }).click();
  await expect(reader.getByRole("button", { name: /1 like/ })).toHaveAttribute("aria-pressed", "true");
  await reader.getByRole("button", { name: "Save" }).click();
  await expect(reader.getByRole("button", { name: "Saved" })).toBeVisible();

  await reader.getByLabel("Add a comment").fill(comment);
  await reader.getByRole("button", { name: "Post comment" }).click();
  await expect(reader.getByText(comment)).toBeVisible();
  await expect(reader.getByText(/waiting for review/)).toBeVisible();

  // Guests don't see it yet.
  const { context: guestCtx, page: guest } = await newClient(browser);
  await guest.goto(`/content/${slug}`);
  await expect(guest.getByText("No comments yet.")).toBeVisible();

  // A moderator approves it; now guests see it.
  const { context: modCtx, page: mod } = await newClient(browser);
  await signIn(mod, E2E_MODERATOR.username, E2E_MODERATOR.password, "/admin");
  await mod.goto("/admin/comments");
  await expect(mod.getByText(comment)).toBeVisible();
  await mod.getByRole("button", { name: "Approve" }).first().click();
  await expect(mod.getByText(comment)).toBeHidden();
  await guest.reload();
  await expect(guest.getByText(comment)).toBeVisible();

  // The reader's bookmark and comment appear in their account.
  await reader.goto("/account/bookmarks");
  await expect(reader.getByRole("link", { name: title })).toBeVisible();
  await reader.goto("/account/comments");
  await expect(reader.getByText(comment)).toBeVisible();

  expect(violations).toEqual([]);
  expect(pageErrors).toEqual([]);
  await Promise.all([adminCtx.close(), readerCtx.close(), guestCtx.close(), modCtx.close()]);
});
