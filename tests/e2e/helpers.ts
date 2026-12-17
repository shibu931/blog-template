import { test as base, expect, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { PASSWORD } from "./fixtures";

export { E2E_ADMIN, E2E_AUTHOR, E2E_AUTHOR_2, E2E_MODERATOR, E2E_REGULAR_ADMIN, PASSWORD } from "./fixtures";

let seq = 0;

/**
 * Each browser context acts as a separate client with its own address (198.18.0.0/15 is
 * reserved for testing). The app rate-limits per client IP taken from x-forwarded-for, as
 * set by Vercel's edge, so a whole suite from 127.0.0.1 would otherwise trip the limits.
 */
function testClientIp(): string {
  return `198.18.${Math.floor(Math.random() * 256)}.${1 + Math.floor(Math.random() * 254)}`;
}

export async function newClient(browser: Browser): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": testClientIp() } });
  return { context, page: await context.newPage() };
}

/** Playwright `test` whose default context is a distinct client (see testClientIp). */
export const test = base.extend({
  context: async ({ context }, provide) => {
    await context.setExtraHTTPHeaders({ "x-forwarded-for": testClientIp() });
    await provide(context);
  },
});
export { expect };

export function uniqueUser() {
  seq++;
  const id = `${Date.now().toString(36)}${seq}${Math.floor(Math.random() * 1e4)}`;
  return { name: `E2E ${id}`, username: `e2e_${id}`, email: `e2e_${id}@example.com` };
}

export async function signUp(page: Page, user: ReturnType<typeof uniqueUser>, next?: string) {
  await page.goto(next ? `/sign-up?next=${encodeURIComponent(next)}` : "/sign-up");
  await page.getByLabel("Name", { exact: true }).fill(user.name);
  await page.getByLabel("Username", { exact: true }).fill(user.username);
  await page.getByLabel("Email", { exact: true }).fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
}

export async function signIn(page: Page, identifier: string, password = PASSWORD, next?: string) {
  await page.goto(next ? `/sign-in?next=${encodeURIComponent(next)}` : "/sign-in");
  await page.getByLabel("Email or username", { exact: true }).fill(identifier);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  if (next) await expect(page).toHaveURL(new RegExp(`${next.replace(/[/?]/g, "\\$&")}$`));
}

/** Collects CSP violations reported to the console (Chromium logs every blocked resource). */
export function watchCspViolations(page: Page): string[] {
  const violations: string[] = [];
  page.on("console", (msg) => {
    const text = msg.text();
    if (/Content Security Policy/i.test(text)) violations.push(text);
  });
  return violations;
}

/** Collects uncaught exceptions thrown in the page (hydration/render crashes). */
export function watchPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(`${err.name}: ${err.message}\n${err.stack ?? ""}`.slice(0, 2000)));
  return errors;
}
