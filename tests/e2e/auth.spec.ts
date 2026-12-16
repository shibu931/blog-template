import { expect, test, type Page } from "@playwright/test";

const PASSWORD = "violet-orbit-canyon";
let seq = 0;

function uniqueUser() {
  seq++;
  const id = `${Date.now().toString(36)}${seq}${Math.floor(Math.random() * 1e4)}`;
  return { name: `E2E ${id}`, username: `e2e_${id}`, email: `e2e_${id}@example.com` };
}

async function signUp(page: Page, user: ReturnType<typeof uniqueUser>, next?: string) {
  await page.goto(next ? `/sign-up?next=${encodeURIComponent(next)}` : "/sign-up");
  await page.getByLabel("Name", { exact: true }).fill(user.name);
  await page.getByLabel("Username", { exact: true }).fill(user.username);
  await page.getByLabel("Email", { exact: true }).fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
}

test("anonymous visitors are redirected from account pages to sign-in", async ({ page }) => {
  await page.goto("/account/security");
  await expect(page).toHaveURL(/\/sign-in\?next=%2Faccount%2Fsecurity$/);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});

test("sign up, see profile, sign out, sign back in", async ({ page }) => {
  const user = uniqueUser();
  await signUp(page, user);
  await expect(page).toHaveURL(/\/account$/);
  await expect(page.getByText(user.username, { exact: true })).toBeVisible();
  await expect(page.getByText("Registered user")).toBeVisible();

  const cookies = await page.context().cookies();
  const session = cookies.find((c) => c.name === "session");
  expect(session?.httpOnly).toBe(true);
  expect(session?.sameSite).toBe("Lax");

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.goto("/account");
  await expect(page).toHaveURL(/\/sign-in/);

  await page.getByLabel("Email or username", { exact: true }).fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/account$/);
});

test("validation errors are shown inline without a round trip", async ({ page }) => {
  await page.goto("/sign-up");
  await page.getByLabel("Username", { exact: true }).fill("a");
  await page.getByLabel("Email", { exact: true }).fill("not-an-email");
  await page.getByLabel("Password", { exact: true }).fill("short");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Username must be at least 3 characters.")).toBeVisible();
  await expect(page.getByText("Enter a valid email address.")).toBeVisible();
  await expect(page.getByText(/Password must be at least 10 characters/)).toBeVisible();
  await expect(page).toHaveURL(/\/sign-up$/);
});

test("wrong password shows a generic error", async ({ page }) => {
  await page.goto("/sign-in");
  await page.getByLabel("Email or username", { exact: true }).fill("nobody-here");
  await page.getByLabel("Password", { exact: true }).fill("wrong-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Incorrect email/username or password." })).toBeVisible();
});

test("duplicate username is reported on the field", async ({ page, browser }) => {
  const user = uniqueUser();
  await signUp(page, user);
  await expect(page).toHaveURL(/\/account$/);

  const other = await browser.newPage();
  await signUp(other, { ...uniqueUser(), username: user.username });
  await expect(other.getByText("This username is taken.")).toBeVisible();
  await other.close();
});

test("change password signs out other sessions", async ({ page, browser }) => {
  const user = uniqueUser();
  await signUp(page, user, "/account/security");
  await expect(page).toHaveURL(/\/account\/security$/);

  // Second device.
  const otherContext = await browser.newContext();
  const other = await otherContext.newPage();
  await other.goto("/sign-in");
  await other.getByLabel("Email or username", { exact: true }).fill(user.username);
  await other.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await other.getByRole("button", { name: "Sign in" }).click();
  await expect(other).toHaveURL(/\/account$/);

  await page.reload();
  await expect(page.getByRole("button", { name: "Revoke" })).toHaveCount(1);

  await page.getByLabel("Current password", { exact: true }).fill(PASSWORD);
  await page.getByLabel("New password", { exact: true }).fill("amber-river-planet");
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByText("Password changed. Other sessions were signed out.")).toBeVisible();

  await other.goto("/account");
  await expect(other).toHaveURL(/\/sign-in/);
  await otherContext.close();
});
