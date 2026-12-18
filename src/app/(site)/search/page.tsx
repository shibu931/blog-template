import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { flattenSearchParams, searchQueryParam } from "@/lib/search-params";
import { fontClass } from "@/modules/themes/shared";
import { PostList } from "@/site/components/post-card";
import { SearchBox } from "@/site/components/search-box";
import { getSiteTheme } from "@/site/components/site-frame";
import { currentMinute, loadSearch } from "@/site/data";

// Search results are never indexed: they are infinite, thin and personal.
export const metadata: Metadata = { title: "Search", robots: { index: false, follow: true } };

export default function SearchPage({ searchParams }: PageProps<"/search">) {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-12 sm:px-6">
      <Suspense fallback={<Skeleton className="h-64 w-full" />}>
        <Results searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Results({ searchParams }: Pick<PageProps<"/search">, "searchParams">) {
  const q = searchQueryParam.parse(flattenSearchParams(await searchParams).q) ?? "";
  await connection();
  const theme = await getSiteTheme();
  const posts = q.length >= 2 ? await loadSearch(q, currentMinute()) : [];
  return (
    <div className="flex flex-col gap-6">
      <h1 className={`text-3xl font-semibold tracking-tight ${fontClass(theme.tokens.headingFont)}`}>Search</h1>
      <SearchBox defaultValue={q} id="search-page-q" />
      {q.length < 2 ? (
        <p className="text-muted-foreground">Type at least two characters to search.</p>
      ) : posts.length === 0 ? (
        <p className="text-muted-foreground">No posts match “{q}”.</p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground" role="status">
            {posts.length} {posts.length === 1 ? "result" : "results"} for “{q}”
          </p>
          <PostList posts={posts} variant="horizontal" />
        </>
      )}
    </div>
  );
}
