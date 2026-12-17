"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { retryImportAction } from "../actions";

export function RetryButton({ id, hasDraft, size = "sm" }: { id: string; hasDraft: boolean; size?: "sm" | "default" }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <Button
      type="button"
      size={size}
      variant="outline"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const res = await retryImportAction({ id });
          if (!res.ok) return void toast.error(res.error.message);
          if (res.data.id !== id) {
            toast.success("Extracted again as a new history entry (the existing draft keeps its original extraction).");
            router.push(`/admin/importer/${res.data.id}`);
            return;
          }
          if (res.data.status === "extracted" || res.data.status === "drafted") toast.success("Extracted again.");
          else toast.error(res.data.error ?? "The retry failed.");
          router.refresh();
        })
      }
    >
      {pending ? "Retrying…" : hasDraft ? "Extract again" : "Retry"}
    </Button>
  );
}
