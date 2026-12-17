import { E2E_ADMIN, E2E_AUTHOR, E2E_MODERATOR, expect, newClient, signIn, test } from "./helpers";

const BODY = (stamp: string) =>
  `Notes ${stamp}: the harbour wall catches the first light of morning, and the fishermen sort their nets while gulls argue overhead. ` +
  `By nine the market stalls are open and the smell of grilled mackerel drifts along the quay, drawing visitors from the ferry. ` +
  `Local cooks insist that the freshest catch is always sold before noon, so arriving early matters more than any recipe or guide book could suggest.`;

async function createDraft(page: import("@playwright/test").Page, title: string, body: string) {
  await page.goto("/admin/posts/new");
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByRole("textbox", { name: "Post body" }).click();
  await page.keyboard.insertText(body);
  await page.getByRole("button", { name: "Create draft" }).click();
  await expect(page).toHaveURL(/\/admin\/posts\/[a-f0-9]{24}$/);
}

test("a resubmitted article reaches the duplicates queue and a moderator can clear it", async ({ browser }) => {
  test.setTimeout(180_000);
  const stamp = Date.now().toString(36);
  const body = BODY(stamp);
  const copyTitle = `Harbour mornings (copy) ${stamp}`;

  const { page: admin } = await newClient(browser);
  await signIn(admin, E2E_ADMIN.username, E2E_ADMIN.password, "/admin");
  await createDraft(admin, `Harbour mornings ${stamp}`, body);

  const { page: author } = await newClient(browser);
  await signIn(author, E2E_AUTHOR.username, E2E_AUTHOR.password, "/admin");
  await createDraft(author, copyTitle, body);

  const { page: mod } = await newClient(browser);
  await signIn(mod, E2E_MODERATOR.username, E2E_MODERATOR.password, "/admin");
  // Analysis runs right after the save; allow it a moment.
  await expect(async () => {
    await mod.goto("/admin/moderation?queue=duplicates");
    await expect(mod.getByRole("link", { name: copyTitle })).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 60_000 });

  const card = mod.getByTestId("queue-item").filter({ hasText: copyTitle });
  await expect(card.getByText("identical to existing content", { exact: false })).toBeVisible();
  await expect(card.getByRole("link", { name: `Harbour mornings ${stamp}` })).toBeVisible();
  await card.getByRole("button", { name: "False positive" }).click();
  await expect(mod.getByText("Marked as a false positive.")).toBeVisible();
  await expect(mod.getByTestId("queue-item").filter({ hasText: copyTitle })).toHaveCount(0);

  // The moderator may open the queue but not the scoring rules.
  await mod.goto("/admin/moderation/rules");
  await expect(mod.getByRole("heading", { name: "Page not found" })).toBeVisible();
  // The admin can.
  await admin.goto("/admin/moderation/rules");
  await expect(admin.getByRole("heading", { name: "Moderation rules" })).toBeVisible();
  // An author cannot see the queue at all.
  await author.goto("/admin/moderation");
  await expect(author.getByRole("heading", { name: "Page not found" })).toBeVisible();
});
