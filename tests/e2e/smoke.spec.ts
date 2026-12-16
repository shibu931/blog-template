import { expect, test } from "@playwright/test";

test("home page renders with security headers", async ({ page }) => {
  const response = await page.goto("/");
  expect(response?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

  const headers = response!.headers();
  expect(headers["content-security-policy"]).toContain("object-src 'none'");
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  expect(headers["x-powered-by"]).toBeUndefined();
});

test("cron endpoint rejects unauthenticated calls", async ({ request }) => {
  const res = await request.get("/api/cron/tick");
  expect(res.status()).toBe(401);
  expect((await res.json()).error.code).toBe("UNAUTHENTICATED");
});

test("health endpoint reports degraded without leaking details", async ({ request }) => {
  const res = await request.get("/api/health", { timeout: 30_000 });
  expect(res.status()).toBe(503);
  const body = await res.json();
  expect(body).toEqual({ status: "degraded", checks: { content: "fail", analytics: "fail" } });
  expect(res.headers()["cache-control"]).toBe("no-store");
});

test("unknown routes return 404", async ({ page }) => {
  const response = await page.goto("/this-does-not-exist");
  expect(response?.status()).toBe(404);
});
