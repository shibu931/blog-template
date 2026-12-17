"use client";

import { Bookmark, Heart } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { getReactionStateAction, setReactionAction } from "../actions";
import type { ReactionState } from "../shared";

/** Like and bookmark for one post. Guests see the count and a sign-in prompt. */
export function ReactionBar({ postId, signedIn, nextPath }: { postId: string; signedIn: boolean; nextPath: string }) {
  const [state, setState] = useState<ReactionState | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    let cancelled = false;
    void getReactionStateAction({ postId }).then((res) => {
      if (!cancelled && res.ok) setState(res.data);
    });
    return () => {
      cancelled = true;
    };
  }, [postId]);

  const set = (type: "like" | "bookmark", on: boolean) =>
    start(async () => {
      const res = await setReactionAction({ postId, type, on });
      if (!res.ok) return void toast.error(res.error.message);
      setState(res.data);
    });

  const likes = state?.likes ?? 0;
  const label = `${likes.toLocaleString("en-US")} ${likes === 1 ? "like" : "likes"}`;
  if (!signedIn) {
    return (
      <div className="flex items-center gap-3 text-sm text-muted-foreground">
        <span aria-live="polite">{state ? label : ""}</span>
        <Link href={`/sign-in?next=${encodeURIComponent(nextPath)}`} className="underline">
          Sign in to like or save
        </Link>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-2">
      <Button
        type="button"
        size="sm"
        variant={state?.liked ? "default" : "outline"}
        aria-pressed={!!state?.liked}
        disabled={pending || !state}
        onClick={() => set("like", !state?.liked)}
      >
        <Heart aria-hidden /> {state ? label : "Like"}
      </Button>
      <Button
        type="button"
        size="sm"
        variant={state?.bookmarked ? "default" : "outline"}
        aria-pressed={!!state?.bookmarked}
        disabled={pending || !state}
        onClick={() => set("bookmark", !state?.bookmarked)}
      >
        <Bookmark aria-hidden /> {state?.bookmarked ? "Saved" : "Save"}
      </Button>
    </div>
  );
}
