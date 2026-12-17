/**
 * Sitemap XML (Phase 11). Pure. Sitemaps are chunked (`SITEMAP_CHUNK` URLs, far below the
 * 50,000-URL protocol limit) and tied together by a sitemap index.
 */
export const SITEMAP_CHUNK = 5000;

export interface SitemapEntry {
  url: string;
  lastModified?: Date;
  changeFrequency?: "daily" | "weekly" | "monthly" | "yearly";
  priority?: number;
}

const escapeXml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

export function buildSitemapXml(entries: SitemapEntry[]): string {
  const rows = entries.map((e) => {
    const parts = [`<loc>${escapeXml(e.url)}</loc>`];
    if (e.lastModified) parts.push(`<lastmod>${e.lastModified.toISOString()}</lastmod>`);
    if (e.changeFrequency) parts.push(`<changefreq>${e.changeFrequency}</changefreq>`);
    if (e.priority !== undefined) parts.push(`<priority>${e.priority.toFixed(1)}</priority>`);
    return `<url>${parts.join("")}</url>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${rows.join("")}</urlset>`;
}

export function buildSitemapIndexXml(locations: { url: string; lastModified?: Date }[]): string {
  const rows = locations.map(
    (l) =>
      `<sitemap><loc>${escapeXml(l.url)}</loc>${l.lastModified ? `<lastmod>${l.lastModified.toISOString()}</lastmod>` : ""}</sitemap>`,
  );
  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${rows.join("")}</sitemapindex>`;
}

/** Number of post chunks needed for `postCount` URLs (chunk 0 is the site pages). */
export function chunkCount(postCount: number): number {
  return 1 + Math.ceil(postCount / SITEMAP_CHUNK);
}
