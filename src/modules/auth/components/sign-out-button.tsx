"use client";

import { LogOut } from "lucide-react";
import { useTransition } from "react";
import { Button } from "@/components/ui/button";
import { signOutAction } from "../actions";

export function SignOutButton() {
  const [isPending, startTransition] = useTransition();
  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={isPending}
      onClick={() => startTransition(async () => void (await signOutAction()))}
    >
      <LogOut aria-hidden />
      {isPending ? "Signing out…" : "Sign out"}
    </Button>
  );
}
