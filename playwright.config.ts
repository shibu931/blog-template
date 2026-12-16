import { defineConfig, devices } from "@playwright/test";

const PORT = 3100;

/**
 * E2E tests run against a production build with an in-memory MongoDB replica set
 * (tests/e2e/start-server.ts seeds roles and indexes). No external services needed.
 */
export default defineConfig({
  testDir: "tests/e2e",
  testMatch: "**/*.spec.ts",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: { baseURL: `http://localhost:${PORT}`, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `npm run build && node --conditions=react-server --import tsx tests/e2e/start-server.ts ${PORT}`,
    url: `http://localhost:${PORT}/api/health`,
    timeout: 300_000,
    reuseExistingServer: !process.env.CI,
    env: {
      APP_URL: `http://localhost:${PORT}`,
      MONGODB_URI: "mongodb://placeholder-replaced-by-start-server",
      CRON_SECRET: "e2e-cron-secret-0123456789abcdefghijklmnop",
      AUTH_SECRET: "e2e-auth-secret-0123456789abcdefghijklmnop",
      RATE_LIMIT_STORE: "mongo",
      LOG_LEVEL: "warn",
    },
  },
});
