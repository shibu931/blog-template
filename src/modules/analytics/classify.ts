import { createHmac } from "node:crypto";

/** Pure helpers for turning a request into privacy-light analytics attributes. */

const BOT =
  /bot|crawl|spider|slurp|facebookexternalhit|embedly|preview|headless|phantomjs|lighthouse|pingdom|uptime|monitor|curl|wget|python-requests|httpclient|axios|node-fetch|go-http|java\/|okhttp|scrapy|libwww/i;

export function isBot(userAgent: string | null): boolean {
  return !userAgent || userAgent.length < 10 || BOT.test(userAgent);
}

export interface DeviceInfo {
  type: "desktop" | "mobile" | "tablet";
  browser: string;
  os: string;
}

/** Coarse device summary from the UA. The UA itself is never stored. */
export function parseUserAgent(ua: string): DeviceInfo {
  const type =
    /iPad|Tablet|PlayBook|Silk/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua))
      ? "tablet"
      : /Mobi|iPhone|iPod|Android/i.test(ua)
        ? "mobile"
        : "desktop";
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /OPR\/|Opera/.test(ua)
      ? "Opera"
      : /Firefox\//.test(ua)
        ? "Firefox"
        : /Chrome\/|CriOS/.test(ua)
          ? "Chrome"
          : /Safari\//.test(ua)
            ? "Safari"
            : "Other";
  const os = /Windows/.test(ua)
    ? "Windows"
    : /Android/.test(ua)
      ? "Android"
      : /iPhone|iPad|iPod/.test(ua)
        ? "iOS"
        : /Mac OS X|Macintosh/.test(ua)
          ? "macOS"
          : /Linux|X11/.test(ua)
            ? "Linux"
            : "Other";
  return { type, browser, os };
}

const SEARCH_HOSTS = /(^|\.)(google|bing|duckduckgo|yahoo|baidu|yandex|ecosia|brave|startpage|qwant)\./i;
const SOCIAL_HOSTS =
  /(^|\.)(facebook|instagram|twitter|x|t|linkedin|lnkd|reddit|pinterest|youtube|youtu|tiktok|mastodon|threads|bsky|news\.ycombinator)\.(com|co|be|in|social|app|ycombinator\.com)$/i;
const EMAIL_HOSTS = /(^|\.)(mail\.google|outlook|mail\.yahoo|mail\.proton)\./i;

export interface Utm {
  source?: string;
  medium?: string;
  campaign?: string;
  term?: string;
  content?: string;
}

/** utm_medium/utm_source beat referrer lists; no referrer and no UTM means direct. */
export function classifyChannel(referrerHost: string, utm: Utm | undefined, ownHost: string): string {
  const medium = utm?.medium?.toLowerCase();
  if (medium) {
    if (/^(cpc|ppc|paid|display|banner)/.test(medium)) return "paid";
    if (/mail|newsletter/.test(medium)) return "email";
    if (/social/.test(medium)) return "social";
    if (/organic|search/.test(medium)) return "search";
    return "campaign";
  }
  if (utm?.source) return "campaign";
  if (!referrerHost || referrerHost === ownHost) return "direct";
  if (SEARCH_HOSTS.test(referrerHost)) return "search";
  if (SOCIAL_HOSTS.test(referrerHost)) return "social";
  if (EMAIL_HOSTS.test(referrerHost)) return "email";
  return "referral";
}

/**
 * Cookieless visitor id: a keyed hash of day + network address + user agent. The key is
 * derived from the app secret and the date, so ids cannot be linked across days and the
 * inputs are never stored. Unique visitors are therefore "per day"; returning-visitor
 * metrics are not available without a consent cookie.
 */
export function visitorId(secret: string, day: string, ip: string, ua: string): string {
  const key = createHmac("sha256", secret).update(`analytics-salt:${day}`).digest();
  return createHmac("sha256", key).update(`${ip}|${ua}`).digest("hex").slice(0, 24);
}

const clean = (value: string | undefined, max: number) => (value ? value.trim().slice(0, max) : undefined) || undefined;

export function cleanUtm(utm: Utm | undefined): Utm | undefined {
  if (!utm) return undefined;
  const out: Utm = {
    source: clean(utm.source, 100),
    medium: clean(utm.medium, 100),
    campaign: clean(utm.campaign, 100),
    term: clean(utm.term, 100),
    content: clean(utm.content, 100),
  };
  return Object.values(out).some(Boolean) ? out : undefined;
}

/** Query text for search analytics: lowercased, whitespace collapsed, no control characters. */
export function normalizeQuery(query: string): string {
  return query
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 100);
}
