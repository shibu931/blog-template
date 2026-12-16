import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-6 bg-muted/40 p-6">
      <Link href="/" className="text-sm font-semibold tracking-tight">
        ← Back to site
      </Link>
      <div className="w-full max-w-sm">{children}</div>
    </div>
  );
}
