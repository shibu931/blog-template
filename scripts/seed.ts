/**
 * Idempotent base seed: permission catalog and system roles.
 * Seeds no content and no analytics. Safe to run on every deploy.
 *
 *   npm run seed
 */
import { seedRbac } from "@/modules/rbac";
import { run } from "./lib/cli";

run(async () => {
  const result = await seedRbac();
  console.log(`Seeded ${result.roles} system roles and ${result.permissions} permissions.`);
});
