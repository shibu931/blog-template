import "server-only";
import { notFound, redirect } from "next/navigation";
import { getAuth, type AuthContext } from "@/modules/auth";
import { can, type Permission } from "@/modules/rbac";

/**
 * Page-level guard for /admin. Every admin page calls it, because layouts and pages
 * render independently: a layout check alone does not stop a page from running.
 * Missing permissions render 404 (the page's existence is not disclosed).
 */
export async function requireAdminPage(...permissions: Permission[]): Promise<AuthContext> {
  const auth = await getAuth();
  if (!auth) redirect("/sign-in?next=/admin");
  if (!can(auth.actor, "dashboard.access") || !permissions.every((p) => can(auth.actor, p))) notFound();
  return auth;
}
