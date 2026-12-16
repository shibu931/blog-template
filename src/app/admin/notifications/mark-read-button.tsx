"use client";

import { CheckCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { markNotificationsReadAction } from "@/modules/notifications/actions";

export function MarkAllReadButton() {
  const [isPending, startTransition] = useTransition();
  const router = useRouter();
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={isPending}
      onClick={() =>
        startTransition(async () => {
          const result = await markNotificationsReadAction({});
          if (!result.ok) return void toast.error(result.error.message);
          router.refresh();
        })
      }
    >
      <CheckCheck aria-hidden />
      Mark all read
    </Button>
  );
}
