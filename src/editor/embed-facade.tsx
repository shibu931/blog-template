"use client";
import { useState } from "react";
import { EMBED_LABELS, embedSrc, embedWatchUrl } from "./embed";
import type { EmbedProvider } from "./document";

/**
 * Click-to-load video embed. Nothing is requested from the provider until the reader
 * clicks, so a page view alone leaks nothing to a third party.
 */
export function EmbedFacade({ provider, id, title }: { provider: EmbedProvider; id: string; title?: string }) {
  const [active, setActive] = useState(false);
  const label = title || `${EMBED_LABELS[provider]} video`;
  return (
    <figure className="article-embed">
      <div className="article-embed-frame">
        {active ? (
          <iframe
            src={embedSrc(provider, id)}
            title={label}
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
            sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
          />
        ) : (
          <button type="button" onClick={() => setActive(true)} aria-label={`Load video: ${label}`}>
            <span>Play {EMBED_LABELS[provider]} video</span>
            <small>Loads from {EMBED_LABELS[provider]} when you click</small>
          </button>
        )}
      </div>
      <figcaption>
        <a href={embedWatchUrl(provider, id)} rel="noopener noreferrer nofollow">
          {label} on {EMBED_LABELS[provider]}
        </a>
      </figcaption>
    </figure>
  );
}
