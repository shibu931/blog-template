import { afterAll, inject } from "vitest";

/**
 * Test environment. Values are fixed and non-secret. Each worker gets isolated
 * databases so test files can run in parallel.
 */
const worker = process.env.VITEST_POOL_ID ?? "0";

Object.assign(process.env, {
  NODE_ENV: "test",
  APP_URL: "http://localhost:3000",
  MONGODB_URI: inject("mongoUri"),
  MONGODB_DB: `test_content_${worker}`,
  ANALYTICS_MONGODB_DB: `test_analytics_${worker}`,
  CRON_SECRET: "test-cron-secret-0123456789abcdefghijklmnop",
  AUTH_SECRET: "test-auth-secret-0123456789abcdefghijklmnop",
  RATE_LIMIT_STORE: "memory",
  STORAGE_DRIVER: "mongo",
  LOG_LEVEL: "silent",
});

afterAll(async () => {
  // Imported lazily so pure unit tests never open a connection.
  const { closeAllConnections } = await import("@/server/db/connections");
  await closeAllConnections();
});
