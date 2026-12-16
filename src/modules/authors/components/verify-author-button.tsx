"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { verifyAuthorAction } from "../actions";

export function VerifyAuthorButton({ id, verified }: { id: string; verified: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      type="button"
      variant={verified ? "outline" : "default"}
      disabled={pending}
      onClick={() =>
        start(async () => {
          const res = await verifyAuthorAction({ id, verified: !verified });
          if (!res.ok) return void toast.error(res.error.message);
          toast.success(verified ? "Verification removed." : "Author verified.");
          router.refresh();
        })
      }
    >
      {verified ? "Remove verification" : "Verify author"}
    </Button>
  );
}
