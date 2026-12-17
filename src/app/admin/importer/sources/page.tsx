import type { Metadata } from "next";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { listSources } from "@/modules/importer";
import { ImporterTabs } from "@/modules/importer/components/importer-tabs";
import { DeleteSourceButton, SourceDialog } from "@/modules/importer/components/source-manager";
import { requireAdminPage } from "../../_lib/guard";

export const metadata: Metadata = { title: "Source profiles" };

export default async function SourcesPage() {
  const { actor } = await requireAdminPage("importer.manage");
  const sources = await listSources(actor);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Story Importer"
        description="Sites you hold permission for: how to read them, and whether the live site may be fetched."
        actions={<SourceDialog trigger={<Button size="sm">Add source</Button>} />}
      />
      <ImporterTabs current="/admin/importer/sources" />
      {sources.length === 0 ? (
        <EmptyState
          title="No source profiles"
          description="Archive snapshots work without one. Add a profile to fetch an authorized live site, record the permission, or tune extraction for a site."
        />
      ) : (
        <ul className="flex flex-col divide-y rounded-lg border" data-testid="source-list">
          {sources.map((s) => (
            <li key={s.id} className="flex flex-wrap items-start justify-between gap-3 p-4">
              <div className="flex min-w-0 flex-col gap-1">
                <p className="font-medium">
                  {s.name} <span className="font-mono text-xs text-muted-foreground">{s.domain}</span>
                </p>
                <div className="flex flex-wrap gap-2">
                  <Badge variant={s.allowLive ? "secondary" : "outline"}>
                    {s.allowLive ? "Live fetching allowed" : "Archive only"}
                  </Badge>
                  {s.contentSelectors.length > 0 && <Badge variant="outline">Custom content selectors</Badge>}
                </div>
                {(s.rightsHolder || s.permissionReference) && (
                  <p className="text-sm text-muted-foreground">
                    {s.rightsHolder && `Rights holder: ${s.rightsHolder}. `}
                    {s.permissionReference && `Permission: ${s.permissionReference}.`}
                  </p>
                )}
              </div>
              <div className="flex gap-1">
                <SourceDialog
                  source={s}
                  trigger={
                    <Button size="sm" variant="outline">
                      Edit<span className="sr-only"> {s.name}</span>
                    </Button>
                  }
                />
                <DeleteSourceButton source={s} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
