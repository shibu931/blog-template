"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { followAuthorAction, unfollowAuthorAction } from "../actions";

/** Follow/unfollow for one author. Signed-out readers get a sign-in link instead. */
export function FollowButton({
  authorId,
  authorName,
  initialFollowing,
  initialCount,
  signedIn,
  nextPath,
  isSelf,
}: {
  authorId: string;
  authorName: string;
  initialFollowing: boolean;
  initialCount: number;
  signedIn: boolean;
  nextPath: string;
  isSelf: boolean;
}) {
  const [following, setFollowing] = useState(initialFollowing);
  const [count, setCount] = useState(initialCount);
  const [pending, start] = useTransition();

  const countLabel = `${count.toLocaleString("en-US")} ${count === 1 ? "follower" : "followers"}`;
  if (isSelf) return <span className="text-sm text-muted-foreground">{countLabel}</span>;
  if (!signedIn) {
    return (
      <span className="flex items-center gap-3 text-sm text-muted-foreground">
        <Button asChild size="sm" variant="outline">
          <Link href={`/sign-in?next=${encodeURIComponent(nextPath)}`}>Sign in to follow</Link>
        </Button>
        {countLabel}
      </span>
    );
  }
  return (
    <span className="flex items-center gap-3 text-sm text-muted-foreground">
      <Button
        type="button"
        size="sm"
        variant={following ? "outline" : "default"}
        aria-pressed={following}
        aria-label={`${following ? "Unfollow" : "Follow"} ${authorName}`}
        disabled={pending}
        onClick={() =>
          start(async () => {
            const res = following ? await unfollowAuthorAction({ authorId }) : await followAuthorAction({ authorId });
            if (!res.ok) return void toast.error(res.error.message);
            setCount((c) => Math.max(0, c + (following ? -1 : 1)));
            setFollowing(!following);
          })
        }
      >
        {following ? "Following" : "Follow"}
      </Button>
      <span aria-live="polite">{countLabel}</span>
    </span>
  );
}
