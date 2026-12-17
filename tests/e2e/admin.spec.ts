import {
  newClient,
  E2E_ADMIN,
  signIn,
  signUp,
  uniqueUser,
  watchCspViolations,
  watchPageErrors,
  expect,
  test,
} from "./helpers";

test("registered users have no dashboard access", async ({ page }) => {
  await signUp(page, uniqueUser());
  await expect(page).toHaveURL(/\/account$/);
  // Their account page does not offer a dashboard link.
  await expect(page.getByRole("link", { name: "Dashboard" })).toHaveCount(0);
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "No dashboard access" })).toBeVisible();
  await page.goto("/admin/users");
  await expect(page.getByRole("heading", { name: "No dashboard access" })).toBeVisible();
  await expect(page.getByText("@e2eadmin")).toHaveCount(0);
});

test("super admin sees the full shell under the strict CSP", async ({ page }) => {
  const violations = watchCspViolations(page);
  const pageErrors = watchPageErrors(page);
  await signIn(page, E2E_ADMIN.username, E2E_ADMIN.password, "/admin");

  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  const nav = page.locator("[data-sidebar=sidebar]");
  for (const name of ["Overview", "Notifications", "Users", "Settings", "Audit log"]) {
    await expect(nav.getByRole("link", { name, exact: true })).toBeVisible();
  }
  await expect(page.getByText("Users", { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Sign-ups per day" })).toBeVisible();

  // Chart has a table view with the same numbers.
  await page.getByRole("button", { name: "Show table" }).first().click();
  await expect(page.getByRole("columnheader", { name: "Day (UTC)" })).toBeVisible();

  expect(pageErrors).toEqual([]);

  // Command palette navigation.
  await page.keyboard.press("Control+k");
  await page.getByPlaceholder("Go to a page or post…").fill("audit");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/admin\/audit-log$/);
  await expect(page.getByRole("heading", { name: "Audit log" })).toBeVisible();
  await expect(page.getByText("auth.signed_in").first()).toBeVisible();

  expect(violations).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test("changing a user's role notifies them and changes what they can open", async ({ browser }) => {
  test.setTimeout(60_000);
  const member = uniqueUser();
  const { context: memberContext, page: memberPage } = await newClient(browser);
  await signUp(memberPage, member);
  await expect(memberPage).toHaveURL(/\/account$/);

  const { context: adminContext, page: admin } = await newClient(browser);
  const adminViolations = watchCspViolations(admin);
  const adminErrors = watchPageErrors(admin);
  await signIn(admin, E2E_ADMIN.username, E2E_ADMIN.password, "/admin");
  await admin.goto("/admin/users");
  await admin.getByRole("searchbox", { name: "Search name, username or email" }).fill(member.username);
  await expect(admin).toHaveURL(new RegExp(`q=${member.username}`));
  await admin.getByRole("link", { name: new RegExp(member.name) }).click();
  await expect(admin.getByRole("heading", { name: member.name })).toBeVisible();

  await admin.getByRole("combobox", { name: "Role" }).click();
  await admin.getByRole("option", { name: "Author" }).click();
  await admin.getByRole("button", { name: "Change role" }).click();
  await expect(admin.getByText("Role changed. The user has been notified.")).toBeVisible();
  // Direct load of the dynamic-segment page (not only client navigation) under the strict CSP.
  await admin.reload();
  await expect(admin.getByRole("heading", { name: "Role" })).toBeVisible();
  expect(adminViolations).toEqual([]);
  expect(adminErrors).toEqual([]);

  // The member now has the dashboard, a notification, and no Users page.
  await memberPage.goto("/admin");
  await expect(memberPage.getByRole("heading", { name: "Overview" })).toBeVisible();
  await memberPage.getByRole("button", { name: "Notifications, 1 unread" }).click();
  await expect(memberPage.getByRole("link", { name: "Your role was changed" })).toBeVisible();
  await memberPage.getByRole("button", { name: "Mark all read" }).click();
  await expect(memberPage.getByRole("button", { name: "Notifications", exact: true })).toBeVisible();
  await expect(memberPage.locator("[data-sidebar=sidebar]").getByRole("link", { name: "Users" })).toHaveCount(0);
  await memberPage.goto("/admin/users");
  await expect(memberPage.getByRole("heading", { name: "Page not found" })).toBeVisible();

  await memberContext.close();
  await adminContext.close();
});

test.describe("small screens", () => {
  test.use({ viewport: { width: 360, height: 740 } });

  test("the sidebar becomes a sheet and nothing overflows", async ({ page }) => {
    await signIn(page, E2E_ADMIN.username, E2E_ADMIN.password, "/admin");
    await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Audit log", exact: true })).toBeHidden();

    await page.getByRole("button", { name: "Toggle Sidebar" }).first().click();
    const sheet = page.getByRole("dialog");
    await sheet.getByRole("link", { name: "Users", exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/users$/);
    await expect(page.getByRole("heading", { name: "Users" })).toBeVisible();

    for (const path of ["/admin", "/admin/users", "/admin/audit-log", "/admin/settings"]) {
      await page.goto(path);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `${path} overflows horizontally`).toBeLessThanOrEqual(0);
    }
  });
});
