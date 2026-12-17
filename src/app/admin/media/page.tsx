import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/shared/page-header";
import { listMedia } from "@/modules/media";
import { MediaLibrary } from "@/modules/media/components/media-library";
import { getMediaUsage } from "@/modules/posts";
import { can } from "@/modules/rbac";
import { requireAdminPage } from "../_lib/guard";

export const metadata: Metadata = { title: "Media" };

export default async function MediaPage() {
  const { actor } = await requireAdminPage();
  if (!can(actor, "media.manage.own") && !can(actor, "media.manage.any")) notFound();
  const page = await listMedia(actor, { limit: 24 });
  const usage = await getMediaUsage(page.items.map((m) => m.id));
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Media"
        description={
          can(actor, "media.manage.any")
            ? "Every image in the library."
            : "Your uploaded images. Use them in posts from the editor."
        }
      />
      <MediaLibrary
        mode="manage"
        initialItems={page.items.map((m) => ({ ...m, usageCount: usage.get(m.id) ?? 0 }))}
        initialNext={page.nextBefore}
      />
    </div>
  );
}
