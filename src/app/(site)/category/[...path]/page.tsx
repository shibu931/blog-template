import type { Metadata } from "next";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { flattenSearchParams } from "@/lib/search-params";
import { ListingView, listingMeta, parseBefore } from "@/site/listing";

const toPath = (segments: string[]) => segments.map(decodeURIComponent).join("/");

export async function generateMetadata({ params, searchParams }: PageProps<"/category/[...path]">): Promise<Metadata> {
  const path = toPath((await params).path);
  const before = parseBefore(flattenSearchParams(await searchParams).before);
  return listingMeta({ kind: "category", path }, before, `/category/${path}`);
}

export default function CategoryPage({ params, searchParams }: PageProps<"/category/[...path]">) {
  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-12 sm:px-6">
      <Suspense fallback={<Skeleton className="h-64 w-full" />}>
        <Body params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Body({ params, searchParams }: Pick<PageProps<"/category/[...path]">, "params" | "searchParams">) {
  const path = toPath((await params).path);
  const before = parseBefore(flattenSearchParams(await searchParams).before);
  return <ListingView scope={{ kind: "category", path }} before={before} path={`/category/${path}`} />;
}
