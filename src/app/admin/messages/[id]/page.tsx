import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/shared/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateTime } from "@/lib/format";
import { getMessage } from "@/modules/messages";
import { MarkRead, MessageActions } from "@/modules/messages/components/message-actions";
import { can } from "@/modules/rbac";
import { isExpectedError } from "@/server/errors";
import { requireAdminPage } from "../../_lib/guard";

export const metadata: Metadata = { title: "Message" };

export default async function MessagePage({ params }: PageProps<"/admin/messages/[id]">) {
  const { actor } = await requireAdminPage("message.read");
  const { id } = await params;
  const message = await getMessage(actor, { id }).catch((err: unknown) => {
    if (isExpectedError(err)) notFound();
    throw err;
  });
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={message.subject || "(no subject)"}
        description={
          <>
            From {message.name} &lt;{message.email}&gt; · {formatDateTime(message.createdAt)} · sent from{" "}
            <Link href={`/${message.pageSlug}`} className="underline underline-offset-4">
              /{message.pageSlug}
            </Link>
          </>
        }
      />
      {message.spam && (
        <p role="note" className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
          Suspected spam: {message.spamReason || "marked as spam"} Spam is deleted after 30 days.
        </p>
      )}
      <Card>
        <CardHeader>
          <CardTitle as="h2" className="sr-only">
            Message
          </CardTitle>
        </CardHeader>
        <CardContent>
          {/* Plain text only: never rendered as HTML. */}
          <p className="text-sm leading-relaxed whitespace-pre-wrap">{message.message}</p>
        </CardContent>
      </Card>
      {message.status === "new" && <MarkRead id={message.id} />}
      <MessageActions message={message} canManage={can(actor, "message.manage")} />
    </div>
  );
}
