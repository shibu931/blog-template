import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { RelativeTime } from "@/components/shared/relative-time";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { flattenSearchParams, hrefWith, lenient } from "@/lib/search-params";
import { listMessages, MESSAGE_BOXES, type MessageBox } from "@/modules/messages";
import { requireAdminPage } from "../_lib/guard";

export const metadata: Metadata = { title: "Messages" };

const BOX_LABEL: Record<MessageBox, string> = { inbox: "Inbox", archived: "Archived", spam: "Spam" };

const paramsSchema = z.object({
  box: lenient(z.enum(MESSAGE_BOXES)),
  page: lenient(z.coerce.number().int().min(1).max(10_000)),
});

export default async function MessagesPage({ searchParams }: PageProps<"/admin/messages">) {
  const { actor } = await requireAdminPage("message.read");
  const params = paramsSchema.parse(flattenSearchParams(await searchParams));
  const box = params.box ?? "inbox";
  const page = params.page ?? 1;
  const list = await listMessages(actor, box, page);
  const pages = Math.max(1, Math.ceil(list.total / list.pageSize));
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Messages"
        description="Sent with the contact form on your pages. Suspected spam is deleted after 30 days."
      />
      <nav aria-label="Message folders" className="flex gap-2">
        {MESSAGE_BOXES.map((b) => (
          <Button key={b} asChild size="sm" variant={b === box ? "default" : "outline"}>
            <Link
              href={b === "inbox" ? "/admin/messages" : `/admin/messages?box=${b}`}
              aria-current={b === box ? "page" : undefined}
            >
              {BOX_LABEL[b]}
            </Link>
          </Button>
        ))}
      </nav>
      <Card>
        <CardContent className="pt-6">
          {list.items.length === 0 ? (
            <EmptyState
              title={box === "inbox" ? "No messages" : `Nothing in ${BOX_LABEL[box].toLowerCase()}`}
              description="Turn on the contact form for a page (Admin → Pages) to receive messages."
            />
          ) : (
            <ul className="flex flex-col divide-y">
              {list.items.map((m) => (
                <li key={m.id}>
                  <Link
                    href={`/admin/messages/${m.id}`}
                    className="flex flex-col gap-0.5 py-3 hover:bg-muted/40 sm:px-2"
                  >
                    <span className="flex items-center gap-2 text-sm">
                      {m.status === "new" && (
                        <span className="size-2 rounded-full bg-primary" aria-label="Unread" role="img" />
                      )}
                      <span className={m.status === "new" ? "font-semibold" : "font-medium"}>{m.name}</span>
                      <span className="truncate text-muted-foreground">{m.subject || "(no subject)"}</span>
                      <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                        <RelativeTime date={m.createdAt} />
                      </span>
                    </span>
                    <span className="line-clamp-1 text-sm text-muted-foreground">{m.preview}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {pages > 1 && (
            <div className="mt-4 flex items-center gap-2 text-sm">
              {page > 1 && (
                <Button asChild variant="outline" size="sm">
                  <Link href={hrefWith("/admin/messages", { box }, { page: String(page - 1) })}>Previous</Link>
                </Button>
              )}
              <span className="text-muted-foreground">
                Page {page} of {pages}
              </span>
              {page < pages && (
                <Button asChild variant="outline" size="sm">
                  <Link href={hrefWith("/admin/messages", { box }, { page: String(page + 1) })}>Next</Link>
                </Button>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
