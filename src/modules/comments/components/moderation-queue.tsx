"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/format";
import { listModerationAction, moderateCommentAction } from "../actions";
import type { CommentStatus, ModerationCommentDTO } from "../shared";

const TABS: { status: CommentStatus; label: string }[] = [
  { status: "pending", label: "Waiting" },
  { status: "published", label: "Published" },
  { status: "rejected", label: "Rejected" },
  { status: "spam", label: "Spam" },
];

/** Review queue for comments. Moderation is always re-checked on the server. */
export function ModerationQueue({
  initialItems,
  initialNext,
  initialCounts,
}: {
  initialItems: ModerationCommentDTO[];
  initialNext: string | null;
  initialCounts: Record<CommentStatus, number>;
}) {
  const [status, setStatus] = useState<CommentStatus>("pending");
  const [items, setItems] = useState(initialItems);
  const [next, setNext] = useState(initialNext);
  const [counts, setCounts] = useState(initialCounts);
  const [pending, start] = useTransition();

  const load = (nextStatus: CommentStatus, before?: string) =>
    start(async () => {
      const res = await listModerationAction({ status: nextStatus, before });
      if (!res.ok) return void toast.error(res.error.message);
      setStatus(nextStatus);
      setItems((prev) => (before ? [...prev, ...res.data.items] : res.data.items));
      setNext(res.data.nextBefore);
      setCounts(res.data.counts);
    });

  const decide = (item: ModerationCommentDTO, to: "published" | "rejected" | "spam") =>
    start(async () => {
      const res = await moderateCommentAction({ id: item.id, status: to });
      if (!res.ok) return void toast.error(res.error.message);
      setItems((prev) => prev.filter((i) => i.id !== item.id));
      setCounts((c) => ({ ...c, [item.status]: Math.max(0, c[item.status] - 1), [to]: c[to] + 1 }));
    });

  return (
    <div className="flex flex-col gap-4">
      <div role="tablist" aria-label="Comment status" className="flex flex-wrap gap-2">
        {TABS.map((t) => (
          <Button
            key={t.status}
            role="tab"
            aria-selected={status === t.status}
            type="button"
            size="sm"
            variant={status === t.status ? "default" : "outline"}
            onClick={() => load(t.status)}
          >
            {t.label} ({counts[t.status]})
          </Button>
        ))}
      </div>
      {items.length === 0 ? (
        <p className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">Nothing here.</p>
      ) : (
        <ul className="flex flex-col divide-y rounded-lg border" aria-busy={pending}>
          {items.map((c) => (
            <li key={c.id} className="flex flex-col gap-2 p-4">
              <p className="text-xs text-muted-foreground">
                <span className="font-medium text-foreground">{c.authorName}</span> · {formatDate(c.createdAt)}
                {c.post && (
                  <>
                    {" · on "}
                    <Link href={c.post.path} className="underline">
                      {c.post.title}
                    </Link>
                  </>
                )}
                {c.holdReason && (
                  <Badge variant="outline" className="ml-2">
                    {c.holdReason}
                  </Badge>
                )}
              </p>
              <p className="break-words whitespace-pre-wrap">{c.body}</p>
              <div className="flex gap-2">
                {c.status !== "published" && (
                  <Button type="button" size="sm" disabled={pending} onClick={() => decide(c, "published")}>
                    Approve
                  </Button>
                )}
                {c.status !== "rejected" && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={pending}
                    onClick={() => decide(c, "rejected")}
                  >
                    Reject
                  </Button>
                )}
                {c.status !== "spam" && (
                  <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => decide(c, "spam")}>
                    Spam
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {next && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="self-center"
          disabled={pending}
          onClick={() => load(status, next)}
        >
          Load more
        </Button>
      )}
    </div>
  );
}
