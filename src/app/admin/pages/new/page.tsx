import type { Metadata } from "next";
import { PageHeader } from "@/components/shared/page-header";
import { PageForm } from "@/modules/pages/components/page-form";
import { can } from "@/modules/rbac";
import { requireAdminPage } from "../../_lib/guard";

export const metadata: Metadata = { title: "New page" };

export default async function NewPagePage() {
  const { actor } = await requireAdminPage("page.manage");
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="New page" description="It stays a draft until you publish it." />
      <PageForm canHtmlBlock={can(actor, "post.htmlBlock")} />
    </div>
  );
}
