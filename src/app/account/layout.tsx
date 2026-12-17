import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getAuth } from "@/modules/auth";
import { SignOutButton } from "@/modules/auth/components/sign-out-button";
import { can } from "@/modules/rbac";

export const metadata: Metadata = { title: "Account", robots: { index: false, follow: false } };

/**
 * The session is read before anything renders, so this area has no static shell: every
 * request renders fully on the server. That is required for the per-request CSP nonce set
 * by proxy.ts (a prerendered shell cannot carry it), and nothing here is shareable anyway.
 */
export const instant = false;

const NAV = [
  { href: "/account", label: "Profile" },
  { href: "/account/preferences", label: "Preferences" },
  { href: "/account/following", label: "Following" },
  { href: "/account/bookmarks", label: "Bookmarks" },
  { href: "/account/comments", label: "Comments" },
  { href: "/account/security", label: "Security" },
] as const;

const AUTHOR_LINK = { href: "/account/author", label: "Author profile" } as const;

export default async function AccountLayout({ children }: LayoutProps<"/account">) {
  const auth = await getAuth();
  if (!auth) redirect("/sign-in?next=/account");
  const showDashboard = can(auth.actor, "dashboard.access");

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-8 px-4 py-10 sm:px-6">
      <header className="flex items-center justify-between gap-4">
        <Link href="/" className="text-sm font-semibold tracking-tight">
          ← Back to site
        </Link>
        <div className="flex items-center gap-2">
          {showDashboard && (
            <Link href="/admin" className="rounded-md px-3 py-2 text-sm font-medium hover:bg-muted">
              Dashboard
            </Link>
          )}
          <SignOutButton />
        </div>
      </header>
      <div className="flex flex-col gap-8 md:flex-row">
        <nav aria-label="Account" className="flex gap-1 md:w-40 md:flex-col">
          {[...NAV.slice(0, 1), ...(can(auth.actor, "post.create") ? [AUTHOR_LINK] : []), ...NAV.slice(1)].map(
            (item) => (
              <Link key={item.href} href={item.href} className="rounded-md px-3 py-2 text-sm hover:bg-muted">
                {item.label}
              </Link>
            ),
          )}
        </nav>
        <main className="min-w-0 flex-1">{children}</main>
      </div>
    </div>
  );
}
