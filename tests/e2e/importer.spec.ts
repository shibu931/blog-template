import { E2E_ADMIN, E2E_AUTHOR, E2E_MODERATOR, E2E_REGULAR_ADMIN, expect, newClient, signIn, test } from "./helpers";

/**
 * Story Importer UI. No test here reaches the Internet Archive: retrieval is covered by unit
 * and integration tests with mocked transports. These check access, validation and profiles.
 */

const IMPORTER_PAGES = [
  "/admin/importer",
  "/admin/importer/history",
  "/admin/importer/sources",
  "/admin/importer/0123456789abcdef01234567",
];

test("only the Super Admin can see or open the Story Importer", async ({ browser }) => {
  test.setTimeout(120_000);
  const { page: superAdmin } = await newClient(browser);
  await signIn(superAdmin, E2E_ADMIN.username, E2E_ADMIN.password, "/admin");
  await expect(superAdmin.getByRole("link", { name: "Story Importer" })).toBeVisible();

  for (const [account, label] of [
    [E2E_REGULAR_ADMIN, "admin"],
    [E2E_MODERATOR, "moderator"],
    [E2E_AUTHOR, "author"],
  ] as const) {
    const { page } = await newClient(browser);
    await signIn(page, account.username, account.password, "/admin");
    await expect(page.getByRole("link", { name: "Story Importer" }), `${label} must not see the nav item`).toHaveCount(
      0,
    );
    for (const path of IMPORTER_PAGES) {
      await page.goto(path);
      await expect(page.getByRole("heading", { name: "Page not found" }), `${label} → ${path}`).toBeVisible();
      await expect(page.getByText("Import history")).toHaveCount(0);
    }
  }
});

test("the Super Admin gets source detection, validation and profile management", async ({ browser }) => {
  test.setTimeout(120_000);
  const stamp = Date.now().toString(36);
  const { page } = await newClient(browser);
  await signIn(page, E2E_ADMIN.username, E2E_ADMIN.password, "/admin");
  await page.goto("/admin/importer");
  await expect(page.getByRole("heading", { name: "Story Importer" })).toBeVisible();

  const address = page.getByLabel("Story address");
  await address.fill("https://web.archive.org/web/20200815031059/https://example.com/story-part-1/");
  await expect(page.getByTestId("source-preview")).toContainText("Internet Archive snapshot");
  await expect(page.getByTestId("source-preview")).toContainText("15 August 2020");

  await address.fill(`https://unauthorized-${stamp}.example/story`);
  await expect(page.getByText("is not an authorized source")).toBeVisible();
  await expect(page.getByRole("button", { name: "Import" })).toBeDisabled();

  await address.fill("http://127.0.0.1/admin");
  await expect(page.getByText("Use the site's domain name, not an IP address.")).toBeVisible();

  // Profiles: add one with live fetching, then the same address is accepted.
  await page.goto("/admin/importer/sources");
  await page.getByRole("button", { name: "Add source" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Name").fill(`Stories ${stamp}`);
  await dialog.getByLabel("Domain").fill(`unauthorized-${stamp}.example`);
  await dialog.getByLabel("Allow fetching the live site").click();
  await dialog.getByLabel("Story content selectors").fill(".storytext");
  await dialog.getByLabel("Rights holder").fill("Former site owner");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Source profile added.")).toBeVisible();
  const row = page
    .getByTestId("source-list")
    .getByRole("listitem")
    .filter({ hasText: `Stories ${stamp}` });
  await expect(row.getByText("Live fetching allowed")).toBeVisible();

  await page.goto("/admin/importer");
  await page.getByLabel("Story address").fill(`https://unauthorized-${stamp}.example/story`);
  await expect(page.getByTestId("source-preview")).toContainText("Authorized original site");
  await expect(page.getByTestId("source-preview")).toContainText(`Stories ${stamp}`);

  // An invalid selector is refused with a readable message.
  await page.goto("/admin/importer/sources");
  await row.getByRole("button", { name: /Edit/ }).click();
  await page.getByRole("dialog").getByLabel("Story content selectors").fill("div[[");
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("dialog").getByText('"div[[" is not a valid CSS selector.')).toBeVisible();
  page.once("dialog", (d) => void d.accept()); // unsaved-changes confirmation
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // Clean up.
  await page.goto("/admin/importer/sources");
  await row.getByRole("button", { name: /Delete/ }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("Source profile deleted.")).toBeVisible();

  await page.goto("/admin/importer/history");
  await expect(
    page.getByRole("navigation", { name: "Story Importer" }).getByRole("link", { name: "Import history" }),
  ).toHaveAttribute("aria-current", "page");
});

test("the Super Admin turns an import into a draft, previews it and compares it with the extraction", async ({
  page,
}) => {
  test.setTimeout(120_000);
  // The seeded import (tests/e2e/start-server.ts): fixture HTML, no network.
  await signIn(page, E2E_ADMIN.username, E2E_ADMIN.password, "/admin/importer/history");
  await page.getByRole("link", { name: "The Lake House - Part 1" }).first().click();
  await expect(page).toHaveURL(/\/admin\/importer\/[a-f0-9]{24}$/);
  const importUrl = page.url();

  await page.getByRole("button", { name: "Create draft" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Title", { exact: true })).toHaveValue("The Lake House - Part 1");
  await expect(dialog.getByLabel("Tags")).toHaveValue("romance, second chances");
  await expect(dialog.getByLabel("Series title")).toHaveValue("The Lake House");
  await expect(dialog.getByLabel("Part")).toHaveValue("1");
  await expect(dialog.getByLabel("Attribution")).toHaveValue(
    /^Originally published by Velvet Rose on velvetnights\.example/,
  );
  await dialog.getByLabel("Title", { exact: true }).fill("");
  await dialog.getByRole("button", { name: "Create draft" }).click();
  await expect(dialog.getByText("Enter a title.")).toBeVisible();
  await dialog.getByLabel("Title", { exact: true }).fill("The Lake House");
  await dialog.getByRole("button", { name: "Create draft" }).click();

  // A draft in the normal editor, never published.
  await expect(page).toHaveURL(/\/admin\/posts\/[a-f0-9]{24}$/);
  await expect(page.getByRole("heading", { name: "The Lake House", level: 1 })).toBeVisible();
  await expect(page.getByText("Imported story: publishing blocked")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Series title" })).toHaveValue("The Lake House");
  await expect(page.getByRole("spinbutton", { name: "Part number" })).toHaveValue("1");
  const editorUrl = page.url();

  // Site preview: the public article template, not public itself.
  await page.getByRole("link", { name: "Site preview" }).click();
  await expect(page).toHaveURL(/\/admin\/posts\/[a-f0-9]{24}\/preview$/);
  await expect(page.getByRole("status").filter({ hasText: "Readers can’t see this page" })).toBeVisible();
  const article = page.locator("article");
  await expect(article.getByRole("heading", { name: "The Lake House", level: 1 })).toBeVisible();
  await expect(article.getByText("Not published")).toBeVisible();
  await expect(article.getByText(/The rain had not stopped/)).toBeVisible();
  await expect(article.getByRole("link", { name: "second chances" })).toBeVisible();
  await expect(article.getByText("Part 1 of The Lake House")).toBeVisible();

  // The import now links its draft, and the comparison shows no edits yet.
  await page.goto(importUrl);
  await expect(page.getByRole("button", { name: "Create draft" })).toHaveCount(0);
  await page.getByRole("link", { name: "Compare" }).click();
  await expect(page.getByText("The draft text is unchanged from the extraction.")).toBeVisible();

  // Rights: a verified status needs its evidence; then the draft may be published.
  await page.goto(importUrl);
  await expect(page.getByText("Publishing the draft from this import is blocked")).toBeVisible();
  await page.getByLabel("Rights status").click();
  await page.getByRole("option", { name: "Permission verified" }).click();
  await page.getByLabel(/^Rights holder/).fill("Velvet Rose");
  await page.getByLabel(/^Evidence reference/).fill("");
  await page.getByRole("button", { name: "Save rights" }).click();
  await expect(page.getByText("Say where the permission, licence or verification is recorded.")).toBeVisible();
  await page.getByLabel(/^Evidence reference/).fill("Email from the author, 3 March 2026");
  await page.getByRole("button", { name: "Save rights" }).click();
  await expect(page.getByText("The draft from this import may be published.")).toBeVisible();
  await expect(page.getByText(/Verified by .* on /)).toBeVisible();

  await page.goto(editorUrl);
  await expect(page.getByRole("heading", { name: "The Lake House", level: 1 })).toBeVisible();
  await expect(page.getByText("Imported story: publishing blocked")).toHaveCount(0);
});
