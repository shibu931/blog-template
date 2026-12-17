import { redirect } from "next/navigation";
import { Suspense } from "react";
import Link from "next/link";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDate } from "@/lib/format";
import { getAuth } from "@/modules/auth";
import { listBookmarks } from "@/modules/reactions";

export default function BookmarksPage() {
  return (
    <section className="flex flex-col gap-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Bookmarks</h1>
        <p className="text-sm text-muted-foreground">Posts you saved to read later.</p>
      </div>
      <Separator />
      <Suspense fallback={<Skeleton className="h-24 w-full" />}>
        <Content />
      </Suspense>
    </section>
  );
}

async function Content() {
  const auth = await getAuth();
  if (!auth) redirect("/sign-in?next=/account/bookmarks");
  const posts = await listBookmarks(auth.actor);
  if (posts.length === 0) return <p className="text-sm text-muted-foreground">You haven&apos;t saved any posts yet.</p>;
  return (
    <ul className="flex flex-col divide-y rounded-lg border">
      {posts.map((p) => (
        <li key={p.id} className="flex flex-col gap-0.5 p-4">
          <Link href={p.path} className="font-medium hover:underline">
            {p.title}
          </Link>
          <span className="text-xs text-muted-foreground">
            {p.author ? `${p.author.name} · ` : ""}
            {formatDate(p.publishedAt)}
          </span>
        </li>
      ))}
    </ul>
  );
}
