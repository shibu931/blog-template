/**
 * Recovery: print a single-use password reset link for any account (e.g. a Super Admin
 * who lost their password). Requires database access, so it is as privileged as the DB.
 *
 *   npm run user:reset-password -- --user you@example.com     (email or username)
 */
import { issuePasswordResetLinkAsSystem } from "@/modules/auth";
import { Users } from "@/modules/users";
import { parseArgs, run } from "./lib/cli";

run(async () => {
  const { user: identifier } = parseArgs();
  if (typeof identifier !== "string") throw new Error("Usage: npm run user:reset-password -- --user <email|username>");
  const value = identifier.trim().toLowerCase();
  const user = await Users()
    .findOne(value.includes("@") ? { email: value } : { username: value })
    .lean();
  if (!user) throw new Error("No such user.");
  const { url, expiresAt } = await issuePasswordResetLinkAsSystem(user._id.toString());
  console.log(`Reset link for "${user.username}" (valid until ${expiresAt.toISOString()}):\n\n  ${url}\n`);
});
