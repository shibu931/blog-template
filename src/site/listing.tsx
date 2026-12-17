import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { z } from "zod";
import { env } from "@/env";
import { listingMetadata, notFoundMetadata } from "@/lib/seo";
import { fontClass } from "@/modules/themes/shared";
import { FollowControl } from "./components/follow-control";
import { PostList } from "./components/post-card";
import { getSiteTheme } from "./components/site-frame";
import { currentMinute, loadListing, type ListingScope } from "./data";

const beforeSchema = z.iso.datetime();

/** `?before=` is a cursor from our own links; anything else means the first page. */
export function parseBefore(raw: string | string[] | undefined): string | null {
  const parsed = beforeSchema.safeParse(Array.isArray(raw) ? raw[0] : raw);
  return parsed.success ? parsed.data : null;
}

export async function listingMeta(scope: ListingScope, before: string | null, path: string): Promise<Metadata> {
  await connection();
  const theme = await getSiteTheme();
  const data = await loadListing(scope, before, theme.listing.perPage, currentMinute());
  if (!data) return notFoundMetadata;
  // Older pages repeat the first page's description; keep them out of search results.
  return listingMetadata(
    { title: data.title, description: data.description, path, noindex: before !== null || data.posts.length === 0 },
    theme.site,
    env().APP_URL,
  );
}

/** A themed, paginated post list for a scope (all, category, tag or author). */
export async function ListingView({
  scope,
  before,
  path,
}: {
  scope: ListingScope;
  before: string | null;
  path: string;
}) {
  await connection();
  const theme = await getSiteTheme();
  const data = await loadListing(scope, before, theme.listing.perPage, currentMinute());
  if (!data) notFound();
  const { author } = data;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-8">
      <header className="flex flex-col gap-3">
        {data.trail.length > 1 && (
          <p className="text-sm text-muted-foreground">{data.trail.slice(0, -1).join(" › ")}</p>
        )}
        <h1 className={`text-3xl font-semibold tracking-tight ${fontClass(theme.tokens.headingFont)}`}>{data.title}</h1>
        {data.description && <p className="max-w-prose text-muted-foreground">{data.description}</p>}
        {author && (
          <div className="flex flex-col gap-3">
            {author.verified && <p className="text-sm font-medium">Verified author</p>}
            {author.expertise.length > 0 && (
              <p className="text-sm text-muted-foreground">Writes about {author.expertise.join(", ")}</p>
            )}
            <ul className="flex flex-wrap gap-3 text-sm">
              {Object.entries(author.socials)
                .filter(([, href]) => href)
                .map(([key, href]) => (
                  <li key={key}>
                    <a href={href} rel="noopener noreferrer nofollow me" className="underline underline-offset-4">
                      {key}
                    </a>
                  </li>
                ))}
            </ul>
            <FollowControl author={author} nextPath={path} />
          </div>
        )}
      </header>
      {data.posts.length === 0 ? (
        <p className="text-muted-foreground">Nothing has been published here yet.</p>
      ) : (
        <PostList posts={data.posts} variant={theme.listing.cardVariant} headingFont={theme.tokens.headingFont} />
      )}
      {(before || data.nextBefore) && (
        <nav aria-label="Pagination" className="flex items-center justify-between text-sm">
          {before ? (
            <Link href={path} className="underline underline-offset-4">
              Newest posts
            </Link>
          ) : (
            <span />
          )}
          {data.nextBefore && (
            <Link
              href={`${path}?before=${encodeURIComponent(data.nextBefore)}`}
              rel="next"
              className="underline underline-offset-4"
            >
              Older posts
            </Link>
          )}
        </nav>
      )}
    </div>
  );
}
