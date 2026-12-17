import { redirect } from "next/navigation";
import { Suspense } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDate } from "@/lib/format";
import { getAuth } from "@/modules/auth";
import { listOwnComments } from "@/modules/comments";

const STATUS_LABEL = {
  published: "Published",
  pending: "Waiting for review",
  rejected: "Not published",
  spam: "Not published",
} as const;

export default function MyCommentsPage() {
  return (
    <section className="flex flex-col gap-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Comments</h1>
        <p className="text-sm text-muted-foreground">Everything you have written.</p>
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
  if (!auth) redirect("/sign-in?next=/account/comments");
  const comments = await listOwnComments(auth.actor);
  if (comments.length === 0) return <p className="text-sm text-muted-foreground">You haven&apos;t commented yet.</p>;
  return (
    <ul className="flex flex-col divide-y rounded-lg border">
      {comments.map((c) => (
        <li key={c.id} className="flex flex-col gap-1 p-4">
          <p className="break-words whitespace-pre-wrap">{c.body}</p>
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <Badge variant={c.status === "published" ? "default" : "outline"}>{STATUS_LABEL[c.status]}</Badge>
            {formatDate(c.createdAt)}
            {c.post && (
              <>
                {" · on "}
                <Link href={`${c.post.path}#comment-${c.id}`} className="underline">
                  {c.post.title}
                </Link>
              </>
            )}
          </p>
        </li>
      ))}
    </ul>
  );
}
