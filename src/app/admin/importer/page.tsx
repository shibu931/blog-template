import type { Metadata } from "next";
import { PageHeader } from "@/components/shared/page-header";
import { listSources } from "@/modules/importer";
import { ImportForm } from "@/modules/importer/components/import-form";
import { ImporterTabs } from "@/modules/importer/components/importer-tabs";
import { requireAdminPage } from "../_lib/guard";

export const metadata: Metadata = { title: "Story Importer" };

export default async function ImporterPage() {
  const { actor } = await requireAdminPage("importer.manage");
  const sources = await listSources(actor);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Story Importer"
        description="Import an authorized story from an archived or original page. Imports are kept for review; nothing is published automatically."
      />
      <ImporterTabs current="/admin/importer" />
      <ImportForm sources={sources.map((s) => ({ id: s.id, name: s.name, domain: s.domain }))} />
    </div>
  );
}
