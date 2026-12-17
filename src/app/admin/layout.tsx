import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { getAuth } from "@/modules/auth";
import { countUnreadNotifications, listRecentNotifications } from "@/modules/notifications";
import { can, getRole } from "@/modules/rbac";
import { AppSidebar } from "./_components/app-sidebar";
import { AdminBreadcrumbs } from "./_components/breadcrumbs";
import { CommandMenu } from "./_components/command-menu";
import { NotificationsBell } from "./_components/notifications-bell";
import { visibleNav } from "./_lib/nav";

export const metadata: Metadata = {
  title: { default: "Dashboard", template: "%s · Dashboard" },
  robots: { index: false, follow: false },
};

/**
 * The session is read before anything renders, so /admin has no static shell and renders
 * per request. That is required for the per-request CSP nonce (proxy.ts) and is right for
 * a private, per-user dashboard.
 *
 * The checks here shape the UI only. Every admin page re-checks its own permission
 * (`requireAdminPage`), because a layout does not wrap a page's data access.
 */
export const instant = false;

export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  const auth = await getAuth();
  if (!auth) redirect("/sign-in?next=/admin");
  if (!can(auth.actor, "dashboard.access")) return <NoAccess />;

  const [role, notifications, unread, cookieStore] = await Promise.all([
    getRole(auth.user.roleKey),
    listRecentNotifications(auth.actor, 8),
    countUnreadNotifications(auth.actor),
    cookies(),
  ]);
  const nav = visibleNav(auth.actor.permissions);
  const sidebarOpen = cookieStore.get("sidebar_state")?.value !== "false";

  return (
    <TooltipProvider delayDuration={300}>
      <SidebarProvider defaultOpen={sidebarOpen}>
        <AppSidebar
          nav={nav}
          user={{ name: auth.user.name, email: auth.user.email, roleName: role?.name ?? auth.user.roleKey }}
        />
        <SidebarInset>
          <header className="sticky top-0 z-10 flex h-14 shrink-0 items-center gap-2 border-b bg-background/95 px-3 backdrop-blur sm:px-4">
            <SidebarTrigger className="-ml-1" />
            <Separator orientation="vertical" className="mr-1 data-[orientation=vertical]:h-4" />
            <AdminBreadcrumbs nav={nav} />
            <div className="ml-auto flex items-center gap-2">
              <CommandMenu nav={nav} />
              <NotificationsBell items={notifications} unread={unread} />
            </div>
          </header>
          <div className="flex flex-1 flex-col gap-6 p-4 sm:p-6">{children}</div>
        </SidebarInset>
      </SidebarProvider>
    </TooltipProvider>
  );
}

function NoAccess() {
  return (
    <main className="mx-auto flex max-w-md flex-1 flex-col items-center justify-center gap-4 px-6 py-24 text-center">
      <h1 className="text-xl font-semibold tracking-tight">No dashboard access</h1>
      <p className="text-sm text-muted-foreground">
        Your account doesn&apos;t include the dashboard. If you think it should, ask an administrator.
      </p>
      <div className="flex gap-2">
        <Button asChild variant="outline">
          <Link href="/">Back to site</Link>
        </Button>
        <Button asChild>
          <Link href="/account">Your account</Link>
        </Button>
      </div>
    </main>
  );
}
