import type { EmbedProvider } from "./document";

/**
 * Embeds are stored as provider + id, never as a URL or iframe markup (ARCHITECTURE.md §6.2),
 * so the only hosts the site can ever frame are the ones listed here. Pure and isomorphic.
 */
export const EMBED_ORIGINS: Record<EmbedProvider, string> = {
  youtube: "https://www.youtube-nocookie.com",
  vimeo: "https://player.vimeo.com",
};

export const EMBED_LABELS: Record<EmbedProvider, string> = { youtube: "YouTube", vimeo: "Vimeo" };

export interface ParsedEmbed {
  provider: EmbedProvider;
  id: string;
}

/** Recognizes pasted YouTube and Vimeo links; anything else returns null. */
export function parseEmbedUrl(input: string): ParsedEmbed | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const host = url.hostname
    .replace(/^www\./, "")
    .replace(/^m\./, "")
    .toLowerCase();

  if (host === "youtu.be") {
    const id = url.pathname.split("/")[1] ?? "";
    return /^[A-Za-z0-9_-]{11}$/.test(id) ? { provider: "youtube", id } : null;
  }
  if (host === "youtube.com" || host === "youtube-nocookie.com") {
    const [, kind, pathId] = url.pathname.split("/");
    const id =
      kind === "watch"
        ? (url.searchParams.get("v") ?? "")
        : kind === "embed" || kind === "shorts"
          ? (pathId ?? "")
          : "";
    return /^[A-Za-z0-9_-]{11}$/.test(id) ? { provider: "youtube", id } : null;
  }
  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const parts = url.pathname.split("/").filter(Boolean);
    const id = host === "player.vimeo.com" ? (parts[1] ?? "") : (parts.find((p) => /^\d+$/.test(p)) ?? "");
    return /^\d{1,12}$/.test(id) ? { provider: "vimeo", id } : null;
  }
  return null;
}

/** The framed player URL for a stored embed. */
export function embedSrc(provider: EmbedProvider, id: string): string {
  return provider === "youtube"
    ? `${EMBED_ORIGINS.youtube}/embed/${id}?autoplay=1&rel=0`
    : `${EMBED_ORIGINS.vimeo}/video/${id}?autoplay=1&dnt=1`;
}

/** The video's public page, for the "open on provider" link. */
export function embedWatchUrl(provider: EmbedProvider, id: string): string {
  return provider === "youtube" ? `https://www.youtube.com/watch?v=${id}` : `https://vimeo.com/${id}`;
}
