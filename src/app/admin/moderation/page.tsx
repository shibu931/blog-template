import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { RelativeTime } from "@/components/shared/relative-time";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { flattenSearchParams, hrefWith, lenient } from "@/lib/search-params";
import {
  countQueues,
  listQueue,
  listSuspiciousAccounts,
  QUEUES,
  type QueueItemDTO,
  type QueueKey,
} from "@/modules/moderation";
import { ItemActions } from "@/modules/moderation/components/item-actions";
import { can } from "@/modules/rbac";
import { requireAdminPage } from "../_lib/guard";

export const metadata: Metadata = { title: "Moderation" };

const paramsSchema = z.object({
  queue: lenient(z.enum(QUEUES)),
  status: lenient(z.enum(["open", "closed"])),
  cursor: lenient(
    z
      .string()
      .max(40)
      .regex(/^[0-9TZ:.-]+$/),
  ),
});

const QUEUE_LABELS: Record<QueueKey, { label: string; hint: string }> = {
  duplicates: { label: "Duplicates", hint: "Content that closely matches something already on the site." },
  spam: { label: "Spam & quality", hint: "Content with spam or low-quality signals." },
  reports: { label: "Reader reports", hint: "Content readers asked moderators to look at." },
  accounts: { label: "Suspicious accounts", hint: "Accounts whose recent comments were mostly rejected." },
};

const BAND_VARIANT = { high: "destructive", medium: "secondary", low: "outline" } as const;

export default async function ModerationPage({ searchParams }: PageProps<"/admin/moderation">) {
  const { actor } = await requireAdminPage("moderation.queue");
  const params = paramsSchema.parse(flattenSearchParams(await searchParams));
  const queue: QueueKey = params.queue ?? "duplicates";
  const status = params.status ?? "open";
  const canDecide = can(actor, "moderation.decide");
  const canModerateComments = can(actor, "comment.moderate");

  const [counts, page, accounts] = await Promise.all([
    countQueues(actor),
    queue === "accounts" ? null : listQueue(actor, { queue, status, cursor: params.cursor }),
    queue === "accounts" ? listSuspiciousAccounts(actor) : null,
  ]);
  const base = { queue, status };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Moderation"
        description="Review what the automatic checks and your readers flagged. Nothing is removed automatically: every signal is a hint, and you decide."
        actions={
          can(actor, "moderation.rules.manage") ? (
            <Button asChild variant="outline" size="sm">
              <Link href="/admin/moderation/rules">Rules</Link>
            </Button>
          ) : null
        }
      />
      <nav aria-label="Queues" className="flex flex-wrap gap-2">
        {QUEUES.map((q) => (
          <Button key={q} asChild size="sm" variant={q === queue ? "default" : "outline"}>
            <Link href={hrefWith("/admin/moderation", { queue: q })} aria-current={q === queue ? "page" : undefined}>
              {QUEUE_LABELS[q].label} ({counts[q]})
            </Link>
          </Button>
        ))}
      </nav>
      <p className="text-sm text-muted-foreground">{QUEUE_LABELS[queue].hint}</p>

      {queue === "accounts" ? (
        accounts && accounts.length > 0 ? (
          <ul className="flex flex-col divide-y rounded-lg border">
            {accounts.map((a) => (
              <li key={a.userId} className="flex flex-wrap items-center justify-between gap-2 p-4 text-sm">
                <div>
                  <p className="font-medium">{a.name}</p>
                  <p className="text-muted-foreground">
                    {a.rejected} of {a.total} comments in the last 30 days were rejected or marked as spam.
                  </p>
                </div>
                <Button asChild size="sm" variant="outline">
                  <Link href={`/admin/users/${a.userId}`}>Open account</Link>
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState title="No suspicious accounts" description="Nothing stands out right now." />
        )
      ) : (
        <>
          <div className="flex gap-2 text-sm">
            <Link
              className={status === "open" ? "font-medium underline" : "text-muted-foreground"}
              href={hrefWith("/admin/moderation", { ...base, status: "open", cursor: undefined })}
            >
              Open
            </Link>
            <Link
              className={status === "closed" ? "font-medium underline" : "text-muted-foreground"}
              href={hrefWith("/admin/moderation", { ...base, status: "closed", cursor: undefined })}
            >
              Handled
            </Link>
          </div>
          {page && page.items.length > 0 ? (
            <ul className="flex flex-col gap-4">
              {page.items.map((item) => (
                <QueueCard
                  key={item.id}
                  item={item}
                  canDecide={canDecide}
                  canModerateComments={canModerateComments}
                  closed={status === "closed"}
                />
              ))}
            </ul>
          ) : (
            <EmptyState
              title={status === "open" ? "Queue is clear" : "Nothing handled yet"}
              description={status === "open" ? "Nothing needs review here." : "Decisions will appear here."}
            />
          )}
          {page?.nextCursor && (
            <Button asChild variant="outline" className="self-start">
              <Link href={hrefWith("/admin/moderation", { ...base, cursor: page.nextCursor })}>Older</Link>
            </Button>
          )}
        </>
      )}
    </div>
  );
}

function QueueCard({
  item,
  canDecide,
  canModerateComments,
  closed,
}: {
  item: QueueItemDTO;
  canDecide: boolean;
  canModerateComments: boolean;
  closed: boolean;
}) {
  return (
    <li className="flex flex-col gap-3 rounded-lg border p-4" data-testid="queue-item">
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        {item.band && (
          <Badge variant={BAND_VARIANT[item.band]}>
            {item.band} risk · {item.score}
          </Badge>
        )}
        {item.source === "user" && (
          <Badge variant="outline">Reported{item.reporterName ? ` by ${item.reporterName}` : ""}</Badge>
        )}
        {item.priority === "high" && <Badge variant="destructive">High priority</Badge>}
        {item.status === "escalated" && <Badge variant="secondary">Escalated</Badge>}
        <RelativeTime date={item.createdAt} />
      </div>
      {item.subject ? (
        <div className="min-w-0">
          <p className="font-medium">
            {item.subject.href ? (
              <Link href={item.subject.href} className="underline-offset-2 hover:underline">
                {item.subject.title}
              </Link>
            ) : (
              item.subject.title
            )}
            <span className="ml-2 text-xs font-normal text-muted-foreground">
              {item.subject.status.replace("_", " ")}
            </span>
          </p>
          {item.subject.authorName && <p className="text-xs text-muted-foreground">by {item.subject.authorName}</p>}
          {item.subject.excerpt && (
            <p className="mt-1 text-sm break-words whitespace-pre-wrap text-muted-foreground">{item.subject.excerpt}</p>
          )}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">The content is no longer available.</p>
      )}
      {item.source === "user" && (
        <p className="text-sm">
          <span className="font-medium">Reason:</span> {item.reason}
          {item.details ? ` — ${item.details}` : ""}
        </p>
      )}
      {item.signals.length > 0 && (
        <div>
          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Why it was flagged</p>
          <ul className="mt-1 list-disc pl-5 text-sm">
            {item.signals.map((s, i) => (
              <li key={`${s.code}-${i}`}>
                {s.explanation} <span className="text-xs text-muted-foreground">({s.code})</span>
              </li>
            ))}
          </ul>
          <p className="mt-1 text-xs text-muted-foreground">
            These are risk indicators, not a verdict: check the content before deciding.
          </p>
        </div>
      )}
      {item.matches.length > 0 && (
        <div>
          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Similar existing content</p>
          <ul className="mt-1 text-sm">
            {item.matches.map((m) => (
              <li key={`${m.id}-${m.level}`}>
                <Link href={m.href} className="underline">
                  {m.title}
                </Link>{" "}
                <span className="text-xs text-muted-foreground">
                  {m.level} · {Math.round(m.similarity * 100)}%
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {closed ? (
        <p className="text-sm text-muted-foreground">
          {item.status === "resolved" ? "Handled" : "Dismissed"}
          {item.resolution ? `: ${item.resolution}` : ""}
        </p>
      ) : (
        <ItemActions
          id={item.id}
          subjectType={item.subject?.type ?? "post"}
          canDecide={canDecide}
          canModerateComments={canModerateComments}
        />
      )}
    </li>
  );
}
