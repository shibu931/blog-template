import Link from "next/link";
import { Globe, Mail } from "lucide-react";
import {
  siBluesky,
  siDiscord,
  siFacebook,
  siGithub,
  siInstagram,
  siMastodon,
  siMedium,
  siPatreon,
  siPinterest,
  siReddit,
  siSubstack,
  siTelegram,
  siThreads,
  siTiktok,
  siTwitch,
  siWhatsapp,
  siX,
  siYoutube,
  type SimpleIcon,
} from "simple-icons";
import type { ReactNode } from "react";
import { mediaUrl } from "@/lib/media-url";
import {
  footerLine,
  SOCIAL_LABELS,
  socialHref,
  type SocialNetwork,
  type ThemeConfig,
  type ThemeLogo,
} from "@/modules/themes";

const BRAND_ICONS: Partial<Record<SocialNetwork, SimpleIcon>> = {
  x: siX,
  facebook: siFacebook,
  instagram: siInstagram,
  youtube: siYoutube,
  tiktok: siTiktok,
  threads: siThreads,
  bluesky: siBluesky,
  mastodon: siMastodon,
  pinterest: siPinterest,
  reddit: siReddit,
  discord: siDiscord,
  telegram: siTelegram,
  whatsapp: siWhatsapp,
  twitch: siTwitch,
  github: siGithub,
  patreon: siPatreon,
  substack: siSubstack,
  medium: siMedium,
};

/** A single-colour icon in the footer's text colour. */
function SocialIcon({ network }: { network: SocialNetwork }) {
  if (network === "email") return <Mail className="size-5" aria-hidden />;
  if (network === "website") return <Globe className="size-5" aria-hidden />;
  const brand = BRAND_ICONS[network];
  return (
    <svg viewBox="0 0 24 24" className="size-5" fill="currentColor" aria-hidden focusable="false">
      {brand ? (
        <path d={brand.path} />
      ) : (
        // LinkedIn is not in Simple Icons; a plain "in" mark.
        <>
          <path d="M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-4 0v7h-4v-7a6 6 0 0 1 6-6z" />
          <rect width="4" height="12" x="2" y="9" />
          <circle cx="4" cy="4" r="2" />
        </>
      )}
    </svg>
  );
}

const COLUMN_GRID = [
  "",
  "md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]",
  "md:grid-cols-[minmax(0,1.5fr)_repeat(2,minmax(0,1fr))]",
  "md:grid-cols-[minmax(0,1.5fr)_repeat(3,minmax(0,1fr))]",
  "md:grid-cols-[minmax(0,1.5fr)_repeat(4,minmax(0,1fr))]",
] as const;

function FooterLinks({ links, className }: { links: ThemeConfig["footer"]["links"]; className: string }) {
  if (links.length === 0) return null;
  return (
    <nav aria-label="Footer" className={className}>
      {links.map((l) => (
        <Link key={`${l.href}:${l.label}`} href={l.href} className="hover:underline">
          {l.label}
        </Link>
      ))}
    </nav>
  );
}

/** The site footer in one of three layouts. */
export function SiteFooter({
  footer,
  siteName,
  logo,
  showName,
}: {
  footer: ThemeConfig["footer"];
  siteName: string;
  logo: ThemeLogo | null;
  showName: boolean;
}) {
  const line = <p>{footerLine(footer.text, siteName, new Date().getFullYear())}</p>;
  const social =
    footer.social.length > 0 ? (
      <ul aria-label="Social links" className="flex flex-wrap gap-1">
        {footer.social.map((s, i) => (
          <li key={`${s.network}:${i}`}>
            <a
              href={socialHref(s.network, s.url)}
              rel="me noopener"
              aria-label={SOCIAL_LABELS[s.network]}
              title={SOCIAL_LABELS[s.network]}
              className="site-social-link flex rounded-[var(--radius)] p-2"
            >
              <SocialIcon network={s.network} />
            </a>
          </li>
        ))}
      </ul>
    ) : null;
  const brand: ReactNode = footer.showLogo ? (
    <Link
      href="/"
      className="flex items-center gap-2.5"
      aria-label={logo && !showName ? `${siteName} home` : undefined}
    >
      {logo && (
        // eslint-disable-next-line @next/next/no-img-element -- library variants are already resized
        <img
          src={mediaUrl(logo.mediaId, 480)}
          srcSet={`${mediaUrl(logo.mediaId, 480)} 1x, ${mediaUrl(logo.mediaId, 960)} 2x`}
          alt=""
          width={logo.width}
          height={logo.height}
          className="site-logo"
          loading="lazy"
        />
      )}
      {(!logo || showName) && <span className="site-footer-name text-base font-semibold">{siteName}</span>}
    </Link>
  ) : null;
  const about = footer.about ? <p className="max-w-prose leading-relaxed">{footer.about}</p> : null;

  if (footer.layout === "columns") {
    const columns = footer.columns;
    const hasBrand = !!(brand || about || social);
    return (
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-4 py-10 text-sm sm:px-6">
        {(hasBrand || columns.length > 0) && (
          <div
            className={`grid gap-8 sm:grid-cols-2 ${COLUMN_GRID[hasBrand ? columns.length : Math.max(columns.length - 1, 0)]}`}
          >
            {hasBrand && (
              <div className="flex flex-col items-start gap-3">
                {brand}
                {about}
                {social}
              </div>
            )}
            {columns.map((col, i) => (
              <nav key={`${col.heading}:${i}`} aria-label={col.heading} className="flex flex-col gap-3">
                <h2 className="site-footer-heading font-semibold">{col.heading}</h2>
                <ul className="flex flex-col gap-2">
                  {col.links.map((l) => (
                    <li key={`${l.href}:${l.label}`}>
                      <Link href={l.href} className="hover:underline">
                        {l.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </nav>
            ))}
          </div>
        )}
        <div className="flex flex-col-reverse gap-3 border-t border-current/15 pt-6 sm:flex-row sm:items-center sm:justify-between">
          {line}
          <FooterLinks links={footer.links} className="flex flex-wrap gap-x-5 gap-y-1" />
        </div>
      </div>
    );
  }

  if (footer.layout === "centered") {
    return (
      <div className="mx-auto flex w-full max-w-5xl flex-col items-center gap-4 px-4 py-10 text-center text-sm sm:px-6">
        {brand}
        {about}
        <FooterLinks links={footer.links} className="flex flex-wrap justify-center gap-x-5 gap-y-1" />
        {social}
        {line}
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-3 px-4 py-8 text-sm sm:px-6">
      {(brand || about) && (
        <div className="flex flex-col gap-2">
          {brand}
          {about}
        </div>
      )}
      <FooterLinks links={footer.links} className="flex flex-wrap gap-x-5 gap-y-1" />
      {social && <div className="-ml-2">{social}</div>}
      {line}
    </div>
  );
}
