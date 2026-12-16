import { defineConfig, devices } from "@playwright/test";

const PORT = 3100;

/**
 * E2E tests run against a production build (`next build && next start`).
 * Phase 1 smoke tests need no database; DB-backed flows (Phase 2+) will start an
 * in-memory replica set and pass its URI through `webServer.env`.
 */
export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: { baseURL: `http://localhost:${PORT}`, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `npm run build && npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}`,
    timeout: 240_000,
    reuseExistingServer: !process.env.CI,
    env: {
      APP_URL: `http://localhost:${PORT}`,
      // Unreachable on purpose: smoke tests must not depend on a database.
      MONGODB_URI: "mongodb://127.0.0.1:1/?serverSelectionTimeoutMS=1000",
      CRON_SECRET: "e2e-cron-secret-0123456789abcdefghijklmnop",
      RATE_LIMIT_STORE: "memory",
      LOG_LEVEL: "warn",
    },
  },
});
