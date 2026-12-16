"use client";

import { Bell } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { RelativeTime } from "@/components/shared/relative-time";
import { markNotificationsReadAction } from "@/modules/notifications/actions";
import type { NotificationDTO } from "@/modules/notifications/shared";
import { cn } from "@/lib/utils";

export function NotificationsBell({ items, unread }: { items: NotificationDTO[]; unread: number }) {
  const [open, setOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const router = useRouter();
  const label = unread > 0 ? `Notifications, ${unread > 99 ? "99+" : unread} unread` : "Notifications";

  const markAll = () =>
    startTransition(async () => {
      const result = await markNotificationsReadAction({});
      if (!result.ok) toast.error(result.error.message);
      router.refresh();
    });

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="relative size-8" aria-label={label}>
          <Bell aria-hidden />
          {unread > 0 && (
            <span
              aria-hidden
              className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold text-primary-foreground"
            >
              {unread > 99 ? "99+" : unread}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(22rem,calc(100vw-2rem))] p-0">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <h2 className="text-sm font-semibold">Notifications</h2>
          {unread > 0 && (
            <Button variant="link" size="sm" className="h-auto p-0" disabled={isPending} onClick={markAll}>
              Mark all read
            </Button>
          )}
        </div>
        {items.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-muted-foreground">You&apos;re all caught up.</p>
        ) : (
          <ul className="max-h-96 divide-y overflow-y-auto">
            {items.map((n) => (
              <li key={n.id} className={cn("px-4 py-3 text-sm", !n.read && "bg-muted/50")}>
                <div className="flex items-start gap-2">
                  {!n.read && <span aria-label="Unread" className="mt-1.5 size-2 shrink-0 rounded-full bg-primary" />}
                  <div className="min-w-0 flex-1">
                    {n.link ? (
                      <Link href={n.link} className="font-medium hover:underline" onClick={() => setOpen(false)}>
                        {n.title}
                      </Link>
                    ) : (
                      <p className="font-medium">{n.title}</p>
                    )}
                    {n.body && <p className="text-muted-foreground">{n.body}</p>}
                    <RelativeTime date={n.createdAt} className="text-xs text-muted-foreground" />
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
        <div className="border-t p-2">
          <Button variant="ghost" size="sm" className="w-full" asChild>
            <Link href="/admin/notifications" onClick={() => setOpen(false)}>
              View all
            </Link>
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
