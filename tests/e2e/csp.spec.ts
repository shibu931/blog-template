import { signUp, uniqueUser, watchCspViolations, expect, test } from "./helpers";

test("signed-in areas get a per-request nonce CSP and still work", async ({ page }) => {
  const violations = watchCspViolations(page);
  await signUp(page, uniqueUser());
  await expect(page).toHaveURL(/\/account$/);

  const first = await page.request.get("/account");
  const second = await page.request.get("/account");
  const csp = first.headers()["content-security-policy"] ?? "";
  expect(csp).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]+' 'strict-dynamic'/);
  expect(csp.match(/script-src[^;]*/)?.[0]).not.toContain("unsafe-inline");
  // Exactly one CSP header (the baseline from next.config.ts must not also apply).
  expect(first.headersArray().filter((h) => h.name.toLowerCase() === "content-security-policy")).toHaveLength(1);
  // Fresh nonce per request.
  expect(second.headers()["content-security-policy"]).not.toBe(csp);

  // Every script in the server-rendered HTML carries this response's nonce. (Chunks that
  // Next's loader inserts later have none and need none: 'strict-dynamic' trusts them, and
  // any blocked script would show up in `violations`.)
  const html = await first.text();
  const nonce = /'nonce-([^']+)'/.exec(csp)?.[1];
  expect(nonce).toBeTruthy();
  const tags = html.match(/<script\b[^>]*>/g) ?? [];
  expect(tags.length).toBeGreaterThan(0);
  for (const tag of tags) expect(tag, "server-rendered script has the response nonce").toContain(`nonce="${nonce}"`);
  await page.reload();

  // Hydrated and interactive: the profile form saves through a Server Action.
  await page.getByLabel("Name", { exact: true }).fill("Nonce Tester");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Profile saved.")).toBeVisible();

  expect(violations).toEqual([]);
});

test("public pages keep the baseline CSP", async ({ request }) => {
  const res = await request.get("/");
  const csp = res.headers()["content-security-policy"] ?? "";
  expect(csp).toContain("script-src 'self' 'unsafe-inline'");
  expect(csp).not.toContain("nonce-");
});
