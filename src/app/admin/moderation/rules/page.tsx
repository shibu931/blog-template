import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { RulesForm } from "@/modules/moderation/components/rules-form";
import { getSettings } from "@/modules/settings";
import { requireAdminPage } from "../../_lib/guard";

export const metadata: Metadata = { title: "Moderation rules" };

export default async function ModerationRulesPage() {
  await requireAdminPage("moderation.rules.manage");
  const rules = await getSettings("moderation");
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Moderation rules"
        description="How sensitive the automatic checks are. Every change is recorded in the audit log."
        actions={
          <Button asChild variant="outline" size="sm">
            <Link href="/admin/moderation">Back to the queue</Link>
          </Button>
        }
      />
      <Card>
        <CardHeader>
          <CardTitle as="h2">Scoring</CardTitle>
          <CardDescription>
            Each check adds points to a 0–100 score. Higher scores are reviewed first; none are removed automatically.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <RulesForm initial={rules} />
        </CardContent>
      </Card>
    </div>
  );
}
