import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDate } from "@/lib/format";
import { listPublicPosts } from "@/modules/posts";

/**
 * Temporary home page: the latest published posts. Replaced by the theme-driven homepage
 * section renderer (and cached rendering) in Phase 7.
 */
export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-8 px-6 py-16">
      <h1 className="text-2xl font-semibold tracking-tight">Latest posts</h1>
      <Suspense fallback={<ListSkeleton />}>
        <LatestPosts />
      </Suspense>
    </main>
  );
}

async function LatestPosts() {
  await connection();
  const posts = await listPublicPosts({ limit: 20 });
  if (posts.length === 0) {
    return (
      <p className="text-muted-foreground">Nothing published yet. Articles will appear here once they are published.</p>
    );
  }
  return (
    <ol className="flex flex-col gap-8">
      {posts.map((post) => (
        <li key={post.id}>
          <article className="flex flex-col gap-1.5">
            <h2 className="text-xl font-semibold tracking-tight">
              <Link href={post.path} className="hover:underline">
                {post.title}
              </Link>
            </h2>
            {post.excerpt && <p className="text-muted-foreground">{post.excerpt}</p>}
            <p className="text-sm text-muted-foreground">
              {post.author ? `${post.author.name} · ` : ""}
              <time dateTime={post.publishedAt}>{formatDate(post.publishedAt)}</time>
              {post.category ? ` · ${post.category.name}` : ""}
            </p>
          </article>
        </li>
      ))}
    </ol>
  );
}

function ListSkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-hidden>
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex flex-col gap-2">
          <Skeleton className="h-6 w-2/3" />
          <Skeleton className="h-4 w-full" />
        </div>
      ))}
    </div>
  );
}
