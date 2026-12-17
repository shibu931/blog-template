import { E2E_ADMIN, E2E_MODERATOR, expect, newClient, signIn, test } from "./helpers";

test("robots, sitemap index and chunks are served; unknown chunks are 404", async ({ request }) => {
  const robots = await request.get("/robots.txt");
  expect(robots.status()).toBe(200);
  const text = await robots.text();
  expect(text).toContain("Disallow: /admin");
  expect(text).toContain("Disallow: /api");
  expect(text).toMatch(/Sitemap: https?:\/\/[^\s]+\/sitemap\.xml/);

  const index = await request.get("/sitemap.xml");
  expect(index.status()).toBe(200);
  expect(index.headers()["content-type"]).toContain("application/xml");
  expect(await index.text()).toContain("<sitemapindex");

  const site = await request.get("/sitemaps/0.xml");
  expect(site.status()).toBe(200);
  expect(await site.text()).toContain("<urlset");

  expect((await request.get("/sitemaps/999999.xml")).status()).toBe(404);
  expect((await request.get("/sitemaps/abc.xml")).status()).toBe(404);
});

test("the home page carries Organization and WebSite structured data", async ({ page }) => {
  await page.goto("/");
  const blocks = await page.locator('script[type="application/ld+json"]').allTextContents();
  const parsed = blocks.flatMap((b) => JSON.parse(b) as { "@type": string }[]);
  expect(parsed.map((p) => p["@type"])).toEqual(expect.arrayContaining(["Organization", "WebSite"]));
});

test("an admin adds a redirect that visitors follow; moderators cannot reach SEO tools", async ({ browser }) => {
  test.setTimeout(120_000);
  const stamp = Date.now().toString(36);
  const from = `/e2e-old-${stamp}`;

  const { page: admin } = await newClient(browser);
  await signIn(admin, E2E_ADMIN.username, E2E_ADMIN.password, "/admin");
  await admin.goto("/admin/redirects");
  await admin.getByLabel("Old address").fill(from);
  await admin.getByLabel("Send visitors to").fill("/content");
  await admin.getByRole("button", { name: "Add redirect" }).click();
  await expect(admin.getByText("Redirect added.")).toBeVisible();
  await expect(admin.getByTestId("redirect-row").filter({ hasText: from })).toBeVisible();

  // A loop is refused with a readable message.
  await admin.getByLabel("Old address").fill("/content");
  await admin.getByLabel("Send visitors to").fill(from);
  await admin.getByRole("button", { name: "Add redirect" }).click();
  await expect(admin.getByText("That would create a redirect loop.").first()).toBeVisible();

  const { page: visitor } = await newClient(browser);
  await visitor.goto(from);
  await expect(visitor).toHaveURL(/\/content$/);

  await admin.goto("/admin/seo");
  await expect(admin.getByRole("heading", { name: "SEO", exact: true })).toBeVisible();
  await expect(admin.getByTestId("seo-summary")).toBeVisible();

  const { page: mod } = await newClient(browser);
  await signIn(mod, E2E_MODERATOR.username, E2E_MODERATOR.password, "/admin");
  for (const path of ["/admin/seo", "/admin/redirects"]) {
    await mod.goto(path);
    await expect(mod.getByRole("heading", { name: "Page not found" })).toBeVisible();
  }

  // Clean up so reruns start fresh.
  await admin.goto("/admin/redirects");
  await admin.getByTestId("redirect-row").filter({ hasText: from }).getByRole("button", { name: "Delete" }).click();
  await expect(admin.getByText("Redirect deleted.")).toBeVisible();
});
