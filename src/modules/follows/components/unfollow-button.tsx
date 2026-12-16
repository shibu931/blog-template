"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { unfollowAuthorAction } from "../actions";

export function UnfollowButton({ authorId, name }: { authorId: string; name: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      disabled={pending}
      aria-label={`Unfollow ${name}`}
      onClick={() =>
        start(async () => {
          const res = await unfollowAuthorAction({ authorId });
          if (!res.ok) return void toast.error(res.error.message);
          router.refresh();
        })
      }
    >
      Unfollow
    </Button>
  );
}
