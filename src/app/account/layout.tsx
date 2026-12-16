import type { Metadata } from "next";
import Link from "next/link";
import { SignOutButton } from "@/modules/auth/components/sign-out-button";

export const metadata: Metadata = { title: "Account", robots: { index: false, follow: false } };

const NAV = [
  { href: "/account", label: "Profile" },
  { href: "/account/security", label: "Security" },
] as const;

export default function AccountLayout({ children }: LayoutProps<"/account">) {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-8 px-6 py-10">
      <header className="flex items-center justify-between gap-4">
        <Link href="/" className="text-sm font-semibold tracking-tight">
          ← Back to site
        </Link>
        <SignOutButton />
      </header>
      <div className="flex flex-col gap-8 md:flex-row">
        <nav aria-label="Account" className="flex gap-1 md:w-40 md:flex-col">
          {NAV.map((item) => (
            <Link key={item.href} href={item.href} className="rounded-md px-3 py-2 text-sm hover:bg-muted">
              {item.label}
            </Link>
          ))}
        </nav>
        <main className="min-w-0 flex-1">{children}</main>
      </div>
    </div>
  );
}
