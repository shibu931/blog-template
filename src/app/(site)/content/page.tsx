import type { Metadata } from "next";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { flattenSearchParams } from "@/lib/search-params";
import { ListingView, listingMeta, parseBefore } from "@/site/listing";

const PATH = "/content";

export async function generateMetadata({ searchParams }: PageProps<"/content">): Promise<Metadata> {
  const before = parseBefore(flattenSearchParams(await searchParams).before);
  return listingMeta({ kind: "all" }, before, PATH);
}

export default function AllPostsPage({ searchParams }: PageProps<"/content">) {
  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-12 sm:px-6">
      <Suspense fallback={<Skeleton className="h-64 w-full" />}>
        <Body searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Body({ searchParams }: Pick<PageProps<"/content">, "searchParams">) {
  const before = parseBefore(flattenSearchParams(await searchParams).before);
  return <ListingView scope={{ kind: "all" }} before={before} path={PATH} />;
}
