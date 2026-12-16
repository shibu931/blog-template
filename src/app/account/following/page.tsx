import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { formatDate } from "@/lib/format";
import { getAuth } from "@/modules/auth";
import { listFollowing } from "@/modules/follows";
import { UnfollowButton } from "@/modules/follows/components/unfollow-button";

export default function FollowingPage() {
  return (
    <section className="flex flex-col gap-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Following</h1>
        <p className="text-sm text-muted-foreground">Authors you follow.</p>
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
  if (!auth) redirect("/sign-in?next=/account/following");
  const following = await listFollowing(auth.actor);
  if (following.length === 0) {
    return <p className="text-sm text-muted-foreground">You aren&apos;t following anyone yet.</p>;
  }
  return (
    <ul className="flex flex-col divide-y rounded-lg border">
      {following.map((f) => (
        <li key={f.authorId} className="flex items-center justify-between gap-4 p-4">
          <div className="flex flex-col gap-0.5">
            <span className="flex items-center gap-2 font-medium">
              {f.displayName}
              {f.verified && <Badge>Verified</Badge>}
            </span>
            <span className="text-xs text-muted-foreground">Following since {formatDate(f.followedAt)}</span>
          </div>
          <UnfollowButton authorId={f.authorId} name={f.displayName} />
        </li>
      ))}
    </ul>
  );
}
