"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { requestLinkCheckAction } from "../actions";

export function LinkCheckButton() {
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const res = await requestLinkCheckAction({});
          if (!res.ok) return void toast.error(res.error.message);
          toast.success(
            res.data.queued
              ? "Link check queued. It runs on the next background tick."
              : "A link check is already queued.",
          );
          router.refresh();
        })
      }
    >
      {pending ? "Queuing…" : "Check links now"}
    </Button>
  );
}
