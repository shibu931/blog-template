"use client";

import { Check, Link2 } from "lucide-react";
import { useState } from "react";

/**
 * Share without third-party scripts: plain links to the networks' own share pages
 * (opened in a new tab, no tracking pixels) plus copy-to-clipboard.
 */
export function ShareLinks({ url, title }: { url: string; title: string }) {
  const [copied, setCopied] = useState(false);
  const u = encodeURIComponent(url);
  const t = encodeURIComponent(title);
  const links = [
    { label: "X", href: `https://twitter.com/intent/tweet?url=${u}&text=${t}` },
    { label: "LinkedIn", href: `https://www.linkedin.com/sharing/share-offsite/?url=${u}` },
    { label: "Email", href: `mailto:?subject=${t}&body=${u}` },
  ];
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm" aria-label="Share this post" role="group">
      <span className="text-muted-foreground">Share</span>
      {links.map((l) => (
        <a
          key={l.label}
          href={l.href}
          target={l.href.startsWith("mailto:") ? undefined : "_blank"}
          rel="noopener noreferrer"
          data-share={l.label.toLowerCase()}
          className="rounded-full border px-3 py-1 hover:bg-muted"
        >
          {l.label}
        </a>
      ))}
      <button
        type="button"
        data-share="copy"
        className="inline-flex items-center gap-1 rounded-full border px-3 py-1 hover:bg-muted"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(url);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          } catch {
            /* clipboard unavailable: the link above still works */
          }
        }}
      >
        {copied ? <Check className="size-3.5" aria-hidden /> : <Link2 className="size-3.5" aria-hidden />}
        {copied ? "Copied" : "Copy link"}
      </button>
      <span role="status" className="sr-only">
        {copied ? "Link copied" : ""}
      </span>
    </div>
  );
}
