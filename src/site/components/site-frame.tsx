import Link from "next/link";
import { draftMode } from "next/headers";
import { connection } from "next/server";
import type { ReactNode } from "react";
import { getAuth } from "@/modules/auth";
import { can } from "@/modules/rbac";
import { mediaUrl } from "@/lib/media-url";
import { getDraftTheme, themeFrameProps, type ThemeConfig } from "@/modules/themes";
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

/** The logo for the active colour mode: the dark version on dark themes when there is one. */
export function activeLogo(theme: ThemeConfig) {
  const { logo, logoDark } = theme.branding;
  return theme.tokens.mode === "dark" && logoDark ? logoDark : logo;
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
  const logo = activeLogo(theme);
  const showName = !logo || theme.branding.showName;
  const name = (
    <Link href="/" className="flex items-center gap-2.5" aria-label={showName ? undefined : `${site.name} home`}>
      {logo && (
        // eslint-disable-next-line @next/next/no-img-element -- library variants are already resized
        <img
          src={mediaUrl(logo.mediaId, 480)}
          srcSet={`${mediaUrl(logo.mediaId, 480)} 1x, ${mediaUrl(logo.mediaId, 960)} 2x`}
          alt=""
          width={logo.width}
          height={logo.height}
          className="site-logo"
          fetchPriority="high"
        />
      )}
      {showName && <span className="site-name text-lg font-semibold tracking-tight">{site.name}</span>}
    </Link>
  );
  const frame = themeFrameProps(theme);

  return (
    <div
      {...frame}
      className={`${frame.className} flex min-h-screen flex-col bg-background text-foreground`}
      style={frame.style as React.CSSProperties}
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
      <header className={`site-header border-b ${header.sticky ? "sticky top-0 z-30" : ""}`}>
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
      <footer className="site-footer border-t">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-3 px-4 py-8 text-sm sm:px-6">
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
