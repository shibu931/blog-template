/**
 * Bootstrap the first Super Admin.
 *
 *   npm run create-super-admin -- --email you@example.com --username you --name "Your Name"
 *
 * Refuses if an active Super Admin already exists. The account is created with a random
 * password that is never shown; instead a single-use 30-minute link is printed for
 * setting the password, so no password ends up in shell history or logs.
 */
import { randomBytes } from "node:crypto";
import { issuePasswordResetLinkAsSystem } from "@/modules/auth";
import { seedRbac, SUPER_ADMIN_ROLE } from "@/modules/rbac";
import { createUser, displayNameSchema, emailSchema, Users, usernameSchema } from "@/modules/users";
import { parseArgs, run } from "./lib/cli";

run(async () => {
  const args = parseArgs();
  const email = emailSchema.parse(args.email);
  const username = usernameSchema.parse(args.username);
  const name = displayNameSchema.parse(args.name ?? username);

  await seedRbac();
  const existing = await Users().countDocuments({ roleKey: SUPER_ADMIN_ROLE, status: "active" });
  if (existing > 0) throw new Error("An active Super Admin already exists. Use the dashboard to add more.");

  const user = await createUser({
    email,
    username,
    name,
    password: randomBytes(32).toString("base64url"),
    roleKey: SUPER_ADMIN_ROLE,
  });
  const { url, expiresAt } = await issuePasswordResetLinkAsSystem(user.id);
  console.log(`Super Admin "${user.username}" created.`);
  console.log(`Set the password within 30 minutes (until ${expiresAt.toISOString()}):\n\n  ${url}\n`);
});
