import { E2E_ADMIN, E2E_AUTHOR, expect, newClient, signIn, test, watchCspViolations, watchPageErrors } from "./helpers";

test("author writes with the rich editor, switches mode, recovers autosaved work and keeps formatting", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const violations = watchCspViolations(page);
  const pageErrors = watchPageErrors(page);
  const title = `Editor ${Date.now().toString(36)}`;

  await signIn(page, E2E_AUTHOR.username, E2E_AUTHOR.password, "/admin");
  await page.goto("/admin/posts/new");
  await page.getByLabel("Title", { exact: true }).fill(title);

  const editor = page.getByRole("textbox", { name: "Post body" });
  await editor.click();
  await page.keyboard.type("Intro with ");
  await page.getByRole("button", { name: "Bold", exact: true }).click();
  await page.keyboard.type("bold words");
  await page.getByRole("button", { name: "Bold", exact: true }).click();
  await page.keyboard.type(".");
  await page.keyboard.press("Enter");

  // Slash menu inserts a table; Simple mode hides advanced blocks.
  await page.keyboard.type("/tab");
  await expect(page.getByRole("option", { name: /Table/ })).toBeVisible();
  await expect(page.getByRole("option", { name: /Code block/ })).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(editor.locator("table")).toBeVisible();

  // Advanced mode adds blocks, and the choice is remembered.
  await page.getByRole("button", { name: "Advanced", exact: true }).click();
  await expect(page.getByRole("button", { name: "Callout", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Create draft" }).click();
  await expect(page).toHaveURL(/\/admin\/posts\/[a-f0-9]{24}$/);
  await expect(page.getByRole("button", { name: "Callout", exact: true })).toBeVisible();

  // Formatting survived the round trip through the server.
  const saved = page.getByRole("textbox", { name: "Post body" });
  await expect(saved.locator("strong")).toHaveText("bold words");
  await expect(saved.locator("table")).toBeVisible();

  // Unsaved edits are autosaved and offered back after a reload.
  await saved.click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" Recovered sentence.");
  await expect(page.getByText(/draft kept at/)).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(3_500); // let the debounced autosave catch up with the last keystrokes
  await page.reload();
  await expect(page.getByTestId("autosave-recovery")).toBeVisible();
  await page.getByRole("button", { name: "Restore them" }).click();
  await expect(page.getByRole("textbox", { name: "Post body" })).toContainText("Recovered sentence.");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("All changes saved")).toBeVisible();
  await page.reload();
  await expect(page.getByTestId("autosave-recovery")).toHaveCount(0);

  // Live checks react to the content.
  await expect(page.getByTestId("post-insights").getByText("No excerpt")).toBeVisible();

  expect(violations).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test("a stale save shows the conflict panel and keeps the author's text", async ({ browser }) => {
  test.setTimeout(120_000);
  const title = `Conflict ${Date.now().toString(36)}`;
  const { context: a, page: pa } = await newClient(browser);
  const { context: b, page: pb } = await newClient(browser);
  await signIn(pa, E2E_ADMIN.username, E2E_ADMIN.password, "/admin");
  await pa.goto("/admin/posts/new");
  await pa.getByLabel("Title", { exact: true }).fill(title);
  await pa.getByRole("textbox", { name: "Post body" }).click();
  await pa.keyboard.type("Original text.");
  await pa.getByRole("button", { name: "Create draft" }).click();
  await expect(pa).toHaveURL(/\/admin\/posts\/[a-f0-9]{24}$/);
  const url = pa.url();

  await signIn(pb, E2E_ADMIN.username, E2E_ADMIN.password, "/admin");
  await pb.goto(url);
  await pb.getByRole("textbox", { name: "Post body" }).click();
  await pb.keyboard.press("Control+End");
  await pb.keyboard.type(" Second window edit.");
  await pb.getByRole("button", { name: "Save changes" }).click();
  await expect(pb.getByText("All changes saved")).toBeVisible();

  await pa.getByRole("textbox", { name: "Post body" }).click();
  await pa.keyboard.press("Control+End");
  await pa.keyboard.type(" First window edit.");
  await pa.getByRole("button", { name: "Save changes" }).click();
  await expect(pa.getByTestId("conflict-panel")).toBeVisible();
  await expect(pa.getByRole("textbox", { name: "Post body" })).toContainText("First window edit.");
  await pa.getByRole("button", { name: "Discard mine and load the latest" }).click();
  await expect(pa.getByRole("textbox", { name: "Post body" })).toContainText("Second window edit.");
  await a.close();
  await b.close();
});
