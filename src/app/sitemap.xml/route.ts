import { connection } from "next/server";
import { sitemapIndexXml } from "@/modules/seo";

/** Sitemap index; points at /sitemaps/<n>.xml. Generated per request from public posts only. */
export async function GET() {
  await connection();
  return new Response(await sitemapIndexXml(), {
    headers: {
      "content-type": "application/xml; charset=utf-8",
      "cache-control": "public, max-age=0, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}
