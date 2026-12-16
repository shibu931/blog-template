import {
  E2E_AUTHOR,
  E2E_AUTHOR_2,
  E2E_MODERATOR,
  expect,
  newClient,
  signIn,
  test,
  watchCspViolations,
  watchPageErrors,
} from "./helpers";

test("author drafts, moderator approves, author publishes; readers see only the published post", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const title = `Field notes ${Date.now().toString(36)}`;
  const slug = title.toLowerCase().replace(/\s+/g, "-");

  // Author writes a draft.
  const { context: authorCtx, page: author } = await newClient(browser);
  const violations = watchCspViolations(author);
  const pageErrors = watchPageErrors(author);
  await signIn(author, E2E_AUTHOR.username, E2E_AUTHOR.password, "/admin");
  await author.locator("[data-sidebar=sidebar]").getByRole("link", { name: "Posts", exact: true }).click();
  await author.getByRole("link", { name: "New post" }).click();
  await author.getByLabel("Title", { exact: true }).fill(title);
  const editor = author.getByRole("textbox", { name: "Post body" });
  await editor.click();
  await author.keyboard.type("Opening paragraph.\n## Findings\nThe birds returned early.");
  await author.getByRole("button", { name: "Create draft" }).click();
  await expect(author.getByRole("heading", { name: title, level: 1 })).toBeVisible();
  const postUrl = author.url();
  expect(postUrl).toMatch(/\/admin\/posts\/[a-f0-9]{24}$/);

  // Drafts are not public (spec 3).
  const { context: readerCtx, page: reader } = await newClient(browser);
  const response = await reader.goto(`/content/${slug}`);
  expect(response?.ok()).toBe(true); // streamed (see DEVELOPMENT_PROGRESS: status codes)
  await expect(reader.getByRole("heading", { name: title })).toHaveCount(0);

  // Another author cannot open it (spec 1).
  const { context: otherCtx, page: other } = await newClient(browser);
  await signIn(other, E2E_AUTHOR_2.username, E2E_AUTHOR_2.password, "/admin");
  await other.goto(postUrl);
  await expect(other.getByText(title)).toHaveCount(0);
  await expect(other.getByRole("heading", { name: /not found/i })).toBeVisible();
  await otherCtx.close();

  // Submit for review.
  await author.getByRole("button", { name: "Submit for review" }).click();
  await author.getByRole("dialog").getByRole("button", { name: "Submit" }).click();
  await expect(author.getByText("Pending review").first()).toBeVisible();

  // Moderator approves from the review queue.
  const { context: modCtx, page: mod } = await newClient(browser);
  await signIn(mod, E2E_MODERATOR.username, E2E_MODERATOR.password, "/admin");
  await mod.goto("/admin/posts?status=pending_review");
  await mod.getByRole("link", { name: title }).click();
  await mod.getByRole("button", { name: "Approve" }).click();
  await mod.getByRole("dialog").getByRole("button", { name: "Approve" }).click();
  await expect(mod.getByText("Approved").first()).toBeVisible();
  await modCtx.close();

  // Author publishes.
  await author.reload();
  await author.getByRole("button", { name: "Publish now" }).click();
  await author.getByRole("dialog").getByRole("button", { name: "Publish" }).click();
  await expect(author.getByRole("link", { name: /View live post/ })).toBeVisible();

  // Readers see it.
  await reader.goto(`/content/${slug}`);
  await expect(reader.getByRole("heading", { name: title, level: 1 })).toBeVisible();
  await expect(reader.getByRole("heading", { name: "Findings", level: 2 })).toHaveAttribute("id", "findings");
  await reader.goto("/");
  await expect(reader.getByRole("link", { name: title })).toBeVisible();

  // The author was notified.
  await author.goto("/admin/notifications");
  await expect(author.getByText(`"${title}" was approved.`)).toBeVisible();

  expect(violations).toEqual([]);
  expect(pageErrors).toEqual([]);
  await authorCtx.close();
  await readerCtx.close();
});
