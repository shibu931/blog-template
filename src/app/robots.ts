import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { env } from "@/env";
import { absoluteUrl } from "@/lib/seo";
import { getSettings } from "@/modules/settings";

/** Private areas are always disallowed; editors can add more or switch indexing off (staging). */
export const ALWAYS_DISALLOWED = ["/admin", "/account", "/api", "/sign-in", "/sign-up", "/search"];

export default async function robots(): Promise<MetadataRoute.Robots> {
  await connection();
  const seo = await getSettings("seo");
  const base = env().APP_URL;
  if (!seo.allowIndexing) return { rules: [{ userAgent: "*", disallow: "/" }] };
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: [...ALWAYS_DISALLOWED, ...seo.extraDisallow] }],
    sitemap: absoluteUrl(base, "/sitemap.xml"),
  };
}
