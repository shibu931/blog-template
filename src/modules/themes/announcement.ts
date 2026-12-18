import type { ThemeConfig } from "./schemas";

/** Cookie holding the key of the announcement a reader closed (read on the server, so no flash). */
export const ANNOUNCEMENT_COOKIE = "site_announcement_closed";

/** Changes whenever the announcement's wording or link changes, so a new one shows again. */
export function announcementKey(a: ThemeConfig["header"]["announcement"]): string {
  const input = `${a.text}\u0000${a.linkLabel}\u0000${a.href}`;
  let hash = 0x811c9dc5; // FNV-1a, 32 bit
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}
