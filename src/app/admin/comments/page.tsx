import type { Metadata } from "next";
import { PageHeader } from "@/components/shared/page-header";
import { listCommentsForModeration } from "@/modules/comments";
import { ModerationQueue } from "@/modules/comments/components/moderation-queue";
import { requireAdminPage } from "../_lib/guard";

export const metadata: Metadata = { title: "Comments" };

export default async function CommentsPage() {
  const { actor } = await requireAdminPage("comment.moderate");
  const page = await listCommentsForModeration(actor, { status: "pending" });
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Comments" description="Approve, reject or mark comments as spam." />
      <ModerationQueue initialItems={page.items} initialNext={page.nextBefore} initialCounts={page.counts} />
    </div>
  );
}
