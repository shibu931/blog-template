/**
 * Playwright web server: in-memory MongoDB replica set + seed + `next start`.
 * Run via playwright.config.ts (after `next build`):
 *   node --conditions=react-server --import tsx tests/e2e/start-server.ts <port>
 */
import { spawn } from "node:child_process";
import path from "node:path";
import { MongoMemoryReplSet } from "mongodb-memory-server";

const port = process.argv[2] ?? "3100";

async function main(): Promise<void> {
  const replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: "wiredTiger" } });
  process.env.MONGODB_URI = replSet.getUri();

  // Seed roles and create indexes with the app's own code.
  const { seedRbac } = await import("@/modules/rbac");
  const { ALL_MODELS } = await import("@/server/db/all-models");
  const { closeAllConnections } = await import("@/server/db/connections");
  for (const model of ALL_MODELS) await model().syncIndexes();
  await seedRbac();
  // A Super Admin with fixed, test-only credentials (tests/e2e/fixtures.ts).
  const { createUser } = await import("@/modules/users");
  const { E2E_ADMIN, E2E_AUTHOR, E2E_AUTHOR_2, E2E_MODERATOR, E2E_REGULAR_ADMIN } = await import("./fixtures");
  await createUser({ ...E2E_ADMIN, roleKey: "super_admin" });
  await createUser({ ...E2E_AUTHOR, roleKey: "author" });
  await createUser({ ...E2E_AUTHOR_2, roleKey: "author" });
  await createUser({ ...E2E_MODERATOR, roleKey: "moderator" });
  await createUser({ ...E2E_REGULAR_ADMIN, roleKey: "admin" });
  await closeAllConnections();

  const nextBin = path.resolve("node_modules/next/dist/bin/next");
  const child = spawn(process.execPath, [nextBin, "start", "-p", port], { stdio: "inherit", env: process.env });

  const shutdown = async () => {
    child.kill();
    await replSet.stop();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
  child.on("exit", async (code) => {
    await replSet.stop();
    process.exit(code ?? 0);
  });
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
