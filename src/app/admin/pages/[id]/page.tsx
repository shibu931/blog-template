import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/shared/page-header";
import { getPageForEdit } from "@/modules/pages";
import { PageForm } from "@/modules/pages/components/page-form";
import { PagePanel } from "@/modules/pages/components/page-panel";
import { can } from "@/modules/rbac";
import { isExpectedError } from "@/server/errors";
import { requireAdminPage } from "../../_lib/guard";

export const metadata: Metadata = { title: "Edit page" };

export default async function EditPagePage({ params }: PageProps<"/admin/pages/[id]">) {
  const { actor } = await requireAdminPage("page.manage");
  const { id } = await params;
  const page = await getPageForEdit(actor, id).catch((err: unknown) => {
    if (isExpectedError(err)) notFound();
    throw err;
  });
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={page.draft.title} description={`/${page.slug}`} />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
        {/* Remounts with fresh values after a save, publish or restore (the version changes). */}
        <PageForm key={page.version} page={page} canHtmlBlock={can(actor, "post.htmlBlock")} />
        <aside aria-label="Publishing">
          <PagePanel page={page} canPublish={can(actor, "page.publish")} canEditTheme={can(actor, "theme.edit")} />
        </aside>
      </div>
    </div>
  );
}
