"use client";

import { Monitor } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { revokeSessionAction, signOutOtherSessionsAction } from "../actions";

export interface SessionListItem {
  id: string;
  userAgent: string | null;
  ipPrefix: string | null;
  createdAt: string;
  lastUsedAt: string;
  current: boolean;
}

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

export function SessionsList({ sessions }: { sessions: SessionListItem[] }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const others = sessions.filter((s) => !s.current).length;

  const run = (fn: () => Promise<{ ok: boolean; error?: { message: string } }>, success: string) =>
    startTransition(async () => {
      const result = await fn();
      if (result.ok) {
        toast.success(success);
        router.refresh();
      } else {
        toast.error(result.error?.message ?? "Something went wrong.");
      }
    });

  return (
    <div className="flex flex-col gap-4">
      <ul className="flex flex-col divide-y divide-border rounded-lg border">
        {sessions.map((s) => (
          <li key={s.id} className="flex items-center gap-4 p-4">
            <Monitor aria-hidden className="size-5 shrink-0 text-muted-foreground" />
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-2 text-sm font-medium">
                {s.userAgent ?? "Unknown device"}
                {s.current ? <Badge variant="secondary">This device</Badge> : null}
              </p>
              <p className="text-xs text-muted-foreground">
                Last active {dateFormat.format(new Date(s.lastUsedAt))}
                {s.ipPrefix ? ` · network ${s.ipPrefix}` : ""} · signed in {dateFormat.format(new Date(s.createdAt))}
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              disabled={isPending}
              onClick={() => run(() => revokeSessionAction({ sessionId: s.id }), "Session signed out.")}
            >
              {s.current ? "Sign out" : "Revoke"}
            </Button>
          </li>
        ))}
      </ul>
      {others > 0 ? (
        <div>
          <Button
            variant="outline"
            disabled={isPending}
            onClick={() => run(() => signOutOtherSessionsAction(), "Signed out of all other sessions.")}
          >
            Sign out of all other sessions
          </Button>
        </div>
      ) : null}
    </div>
  );
}
