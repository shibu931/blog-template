import { connection } from "next/server";
import { env } from "@/env";
import { collectSchema, ingestEvents, isBot, MAX_COLLECT_BYTES, parseUserAgent, visitorId } from "@/modules/analytics";
import { createHmac } from "node:crypto";
import { checkRateLimit } from "@/server/rate-limit";
import { clientIp } from "@/server/http/client-info";

/**
 * First-party analytics collection. Always answers 204 (even for dropped traffic) so the
 * endpoint reveals nothing about bot rules or limits; malformed payloads get 400.
 *
 * Dropped silently: bots, requests with Do-Not-Track / Global Privacy Control, and
 * requests from other sites (origin must match this site). No IP address or user agent is
 * stored; the visitor id is a daily-rotating keyed hash (see classify.ts).
 */
const NO_CONTENT = () => new Response(null, { status: 204, headers: { "cache-control": "no-store" } });

export async function POST(request: Request) {
  await connection();
  const e = env();
  const origin = request.headers.get("origin");
  const appHost = new URL(e.APP_URL).host;
  if (origin) {
    try {
      if (new URL(origin).host !== appHost && new URL(origin).host !== request.headers.get("host")) return NO_CONTENT();
    } catch {
      return new Response(null, { status: 400 });
    }
  }

  const raw = await request.text();
  if (raw.length > MAX_COLLECT_BYTES) return new Response(null, { status: 413 });
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return new Response(null, { status: 400 });
  }
  const parsed = collectSchema.safeParse(json);
  if (!parsed.success) return new Response(null, { status: 400 });

  const ua = request.headers.get("user-agent");
  if (isBot(ua) || request.headers.get("dnt") === "1" || request.headers.get("sec-gpc") === "1") return NO_CONTENT();

  const ip = clientIp(request.headers) ?? "unknown";
  const now = new Date();
  const day = now.toISOString().slice(0, 10);
  const limiterKey = createHmac("sha256", e.AUTH_SECRET).update(`collect:${ip}`).digest("hex").slice(0, 24);
  const limit = await checkRateLimit(`collect:${limiterKey}`, { limit: 240, windowMs: 60_000 });
  if (!limit.allowed) return new Response(null, { status: 429, headers: { "retry-after": "60" } });

  const country = (
    request.headers.get("x-vercel-ip-country") ??
    request.headers.get("cf-ipcountry") ??
    ""
  ).toUpperCase();
  await ingestEvents(parsed.data.events, {
    sid: parsed.data.sid,
    vid: visitorId(e.AUTH_SECRET, day, ip, ua ?? ""),
    device: parseUserAgent(ua ?? ""),
    country: /^[A-Z]{2}$/.test(country) ? country : "",
    ownHost: appHost,
    now,
  });
  return NO_CONTENT();
}
