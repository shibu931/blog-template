import Link from "next/link";
import { cookies, draftMode } from "next/headers";
import { connection } from "next/server";
import type { ReactNode } from "react";
import { getAuth } from "@/modules/auth";
import { can } from "@/modules/rbac";
import { mediaUrl } from "@/lib/media-url";
import { buttonVariants } from "@/components/ui/button";
import {
  ANNOUNCEMENT_COOKIE,
  announcementKey,
  getDraftTheme,
  themeFrameProps,
  type MenuItem,
  type ThemeConfig,
} from "@/modules/themes";
import { loadTheme } from "../data";
import { SearchBox } from "./search-box";
import { AnnouncementBar, MenuLink, MobileMenu, NavDropdown } from "./site-nav";

const MENU_JUSTIFY = { left: "justify-start", center: "justify-center", right: "justify-end" } as const;

/** The menu as a list on wide screens: plain links, and dropdowns for entries with sub-links. */
function DesktopMenu({ items, className }: { items: MenuItem[]; className: string }) {
  return (
    <nav aria-label="Main" className={className}>
      <ul className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
        {items.map((item) =>
          item.children.length > 0 ? (
            <NavDropdown key={`${item.href}:${item.label}`} label={item.label} href={item.href} items={item.children} />
          ) : (
            <li key={`${item.href}:${item.label}`}>
              <MenuLink href={item.href} className="site-menu-link">
                {item.label}
              </MenuLink>
            </li>
          ),
        )}
      </ul>
    </nav>
  );
}

/** The same menu inside the small-screen panel: sub-links listed under their entry. */
function PanelMenu({ items }: { items: MenuItem[] }) {
  return (
    <nav aria-label="Main">
      <ul className="flex flex-col gap-1 text-base">
        {items.map((item) => (
          <li key={`${item.href}:${item.label}`}>
            {item.href ? (
              <MenuLink href={item.href} className="site-menu-link block py-1.5 font-medium">
                {item.label}
              </MenuLink>
            ) : (
              <span className="block py-1.5 font-medium">{item.label}</span>
            )}
            {item.children.length > 0 && (
              <ul className="mb-1 flex flex-col border-l border-current/20 pl-4 text-sm">
                {item.children.map((c) => (
                  <li key={`${c.href}:${c.label}`}>
                    <MenuLink href={c.href} className="site-menu-link block py-1.5">
                      {c.label}
                    </MenuLink>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </nav>
  );
}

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

/** The enabled announcement with its key, unless this reader already closed this wording. */
async function visibleAnnouncement(theme: ThemeConfig): Promise<{ key: string } | null> {
  const a = theme.header.announcement;
  if (!a.enabled || !a.text) return null;
  const key = announcementKey(a);
  if (a.dismissible && (await cookies()).get(ANNOUNCEMENT_COOKIE)?.value === key) return null;
  return { key };
}

/** Header, footer and theme variables around every public page. */
export async function SiteFrame({ children }: { children: ReactNode }) {
  await connection();
  const { theme, preview } = await resolveTheme();
  const { header, site, navigation, footer } = theme;
  const year = new Date().getFullYear();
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

  // Small screens: "inline" shows everything wrapped as before; the others fold it into a menu button.
  const collapse = header.mobileMenu !== "inline";
  const wide = collapse ? "hidden md:flex" : "flex";
  const centered = header.variant === "centered";
  const menu = (className: string) =>
    navigation.length > 0 ? <DesktopMenu items={navigation} className={className} /> : null;
  const search = header.showSearch ? <SearchBox /> : null;
  const cta = header.cta.enabled ? (
    <Link href={header.cta.href} data-slot="button" className={`site-cta ${buttonVariants({ size: "sm" })}`}>
      {header.cta.label}
    </Link>
  ) : null;
  const announcement = await visibleAnnouncement(theme);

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
      {announcement && (
        <AnnouncementBar cookieValue={announcement.key} dismissible={header.announcement.dismissible}>
          {header.announcement.text}
          {header.announcement.href && (
            <>
              {" "}
              <Link href={header.announcement.href} className="font-medium underline underline-offset-2">
                {header.announcement.linkLabel || "Learn more"}
              </Link>
            </>
          )}
        </AnnouncementBar>
      )}
      <header className={`site-header border-b ${header.sticky ? "sticky top-0 z-30" : "relative z-30"}`}>
        <div
          className={`mx-auto flex w-full max-w-5xl gap-x-6 gap-y-2 px-4 py-3 sm:px-6 ${
            centered ? "flex-col items-center" : "flex-wrap items-center"
          }`}
        >
          {name}
          {centered ? (
            <div className={`${wide} flex-wrap items-center justify-center gap-x-6 gap-y-2`}>
              {menu("flex")}
              {search}
              {cta}
            </div>
          ) : header.variant === "minimal" ? (
            <>
              {search && <div className={wide}>{search}</div>}
              {menu(`${wide} ml-auto`)}
              {cta && <div className={wide}>{cta}</div>}
            </>
          ) : (
            <>
              {menu(`${wide} flex-1 ${MENU_JUSTIFY[header.menuAlign]}`)}
              {search && <div className={wide}>{search}</div>}
              {cta && <div className={wide}>{cta}</div>}
            </>
          )}
          {collapse && (
            <div className={centered ? "md:hidden" : "ml-auto md:hidden"}>
              <MobileMenu variant={header.mobileMenu as "dropdown" | "drawer"}>
                <PanelMenu items={navigation} />
                {header.showSearch && <SearchBox id="site-search-menu" />}
                {cta}
              </MobileMenu>
            </div>
          )}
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
