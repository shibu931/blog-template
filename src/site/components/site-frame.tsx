import Link from "next/link";
import { draftMode } from "next/headers";
import { connection } from "next/server";
import type { ReactNode } from "react";
import { getAuth } from "@/modules/auth";
import { can } from "@/modules/rbac";
import { getDraftTheme, themeCssVars, fontClass, type ThemeConfig } from "@/modules/themes";
import { loadTheme } from "../data";
import { SearchBox } from "./search-box";

/** The theme to render: the published one, or the draft for an editor in preview mode. */
async function resolveTheme(): Promise<{ theme: ThemeConfig; preview: boolean }> {
  if ((await draftMode()).isEnabled) {
    const auth = await getAuth();
    if (auth && can(auth.actor, "theme.edit")) return { theme: await getDraftTheme(auth.actor), preview: true };
  }
  return { theme: await loadTheme(), preview: false };
}

export async function getSiteTheme(): Promise<ThemeConfig> {
  return (await resolveTheme()).theme;
}

/** Header, footer and theme variables around every public page. */
export async function SiteFrame({ children }: { children: ReactNode }) {
  await connection();
  const { theme, preview } = await resolveTheme();
  const { header, site, navigation, footer } = theme;
  const year = new Date().getFullYear();
  const nav = (
    <nav aria-label="Main" className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
      {navigation.map((item) => (
        <Link key={`${item.href}:${item.label}`} href={item.href} className="hover:underline">
          {item.label}
        </Link>
      ))}
    </nav>
  );
  const name = (
    <Link href="/" className="site-name text-lg font-semibold tracking-tight">
      {site.name}
    </Link>
  );

  return (
    <div
      className={`site-frame flex min-h-screen flex-col bg-background text-foreground ${fontClass(theme.tokens.bodyFont)} ${theme.tokens.mode === "dark" ? "dark" : ""}`}
      style={themeCssVars(theme) as React.CSSProperties}
      data-theme-preset={theme.preset}
      data-site-mode={theme.tokens.mode}
    >
      {preview && (
        <div role="status" className="bg-primary px-4 py-2 text-center text-sm text-primary-foreground">
          Previewing the unpublished theme draft.{" "}
          {/* Route handler, not a page: it must be a plain anchor (the catch-all page confuses the lint rule). */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a href="/api/theme-preview?mode=off" className="underline">
            Exit preview
          </a>
        </div>
      )}
      <header className={`site-header border-b bg-background ${header.sticky ? "sticky top-0 z-30" : ""}`}>
        <div
          className={`mx-auto flex w-full max-w-5xl gap-4 px-4 py-3 sm:px-6 ${
            header.variant === "centered" ? "flex-col items-center" : "flex-wrap items-center justify-between"
          }`}
        >
          {name}
          {header.variant !== "minimal" && nav}
          {header.showSearch && <SearchBox />}
          {header.variant === "minimal" && nav}
        </div>
      </header>
      <div className="flex flex-1 flex-col">{children}</div>
      {!preview && <script src="/t.js" defer />}
      <footer className="border-t">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-3 px-4 py-8 text-sm text-muted-foreground sm:px-6">
          {footer.links.length > 0 && (
            <nav aria-label="Footer" className="flex flex-wrap gap-x-5 gap-y-1">
              {footer.links.map((l) => (
                <Link key={`${l.href}:${l.label}`} href={l.href} className="hover:underline">
                  {l.label}
                </Link>
              ))}
            </nav>
          )}
          <p>{footer.text || `© ${year} ${site.name}`}</p>
        </div>
      </footer>
    </div>
  );
}
