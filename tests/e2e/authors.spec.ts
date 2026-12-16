import { E2E_ADMIN, E2E_AUTHOR, expect, newClient, signIn, test, watchCspViolations, watchPageErrors } from "./helpers";

test("an author edits their profile and dashboard; an admin verifies them", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const violations = watchCspViolations(page);
  const pageErrors = watchPageErrors(page);
  const bio = `Bio ${Date.now().toString(36)}`;

  await signIn(page, E2E_AUTHOR.username, E2E_AUTHOR.password, "/account");
  await page.getByRole("link", { name: "Author profile" }).click();
  await page.getByLabel("Bio").fill(bio);
  await page.getByLabel("Topics you write about").fill("Birds, Maps");
  await page.getByRole("button", { name: "Save profile" }).click();
  await expect(page.getByText("Profile saved.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Bio")).toHaveValue(bio);
  await expect(page.getByLabel("Topics you write about")).toHaveValue("Birds, Maps");

  // Preferences persist.
  await page.goto("/account/preferences");
  await page.getByLabel("Editor").click();
  await page.getByRole("option", { name: /Advanced/ }).click();
  await expect(page.getByText("Preference saved.")).toBeVisible();

  // The author dashboard shows real figures; authors cannot open the admin author list.
  await page.goto("/admin/author");
  await expect(page.getByRole("heading", { name: "My writing", level: 1 })).toBeVisible();
  await expect(page.getByText("Followers", { exact: true })).toBeVisible();
  await page.goto("/admin/authors");
  await expect(page.getByRole("heading", { name: /not found/i })).toBeVisible();

  // An admin finds the author and verifies them.
  const { context: admin, page: ap } = await newClient(browser);
  await signIn(ap, E2E_ADMIN.username, E2E_ADMIN.password, "/admin");
  await ap.goto("/admin/authors");
  await ap.getByRole("link", { name: E2E_AUTHOR.name }).first().click();
  await ap.getByRole("button", { name: /Verify author|Remove verification/ }).click();
  await expect(ap.getByText(/Author verified|Verification removed/)).toBeVisible();
  await admin.close();

  expect(violations).toEqual([]);
  expect(pageErrors).toEqual([]);
});
