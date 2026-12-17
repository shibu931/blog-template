import type { Metadata } from "next";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { flattenSearchParams } from "@/lib/search-params";
import { ListingView, listingMeta, parseBefore } from "@/site/listing";

export async function generateMetadata({ params, searchParams }: PageProps<"/author/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const before = parseBefore(flattenSearchParams(await searchParams).before);
  return listingMeta({ kind: "author", slug }, before, `/author/${slug}`);
}

export default function AuthorPage({ params, searchParams }: PageProps<"/author/[slug]">) {
  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-12 sm:px-6">
      <Suspense fallback={<Skeleton className="h-64 w-full" />}>
        <Body params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Body({ params, searchParams }: Pick<PageProps<"/author/[slug]">, "params" | "searchParams">) {
  const { slug } = await params;
  const before = parseBefore(flattenSearchParams(await searchParams).before);
  return <ListingView scope={{ kind: "author", slug }} before={before} path={`/author/${slug}`} />;
}
