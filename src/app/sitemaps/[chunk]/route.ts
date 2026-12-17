import { connection } from "next/server";
import { sitemapChunkXml } from "@/modules/seo";

/** One sitemap chunk, e.g. /sitemaps/0.xml. Unknown chunks answer 404. */
export async function GET(_request: Request, ctx: { params: Promise<{ chunk: string }> }) {
  await connection();
  const { chunk } = await ctx.params;
  const match = chunk.match(/^(\d{1,6})\.xml$/);
  const xml = match ? await sitemapChunkXml(Number(match[1])) : null;
  if (xml === null) return new Response("Not found", { status: 404 });
  return new Response(xml, {
    headers: {
      "content-type": "application/xml; charset=utf-8",
      "cache-control": "public, max-age=0, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}
