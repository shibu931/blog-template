import type { Metadata } from "next";
import { PageHeader } from "@/components/shared/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getSettings } from "@/modules/settings";
import { requireAdminPage } from "../_lib/guard";
import { AuthSettingsForm } from "./auth-settings-form";
import { AnalyticsSettingsForm } from "./analytics-settings-form";
import { CommentSettingsForm } from "./comment-settings-form";
import { WorkflowSettingsForm } from "./workflow-settings-form";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  await requireAdminPage("settings.site");
  const [auth, workflow, comments, analytics] = await Promise.all([
    getSettings("auth"),
    getSettings("workflow"),
    getSettings("comments"),
    getSettings("analytics"),
  ]);

  return (
    <>
      <PageHeader title="Settings" description="Site-wide options. Every change is recorded in the audit log." />
      <div className="flex max-w-2xl flex-col gap-6">
        <Card>
          <CardHeader>
            <CardTitle as="h2">Registration</CardTitle>
            <CardDescription>Who can create an account.</CardDescription>
          </CardHeader>
          <CardContent>
            <AuthSettingsForm registrationOpen={auth.registrationOpen} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle as="h2">Publishing workflow</CardTitle>
            <CardDescription>How posts get from draft to published.</CardDescription>
          </CardHeader>
          <CardContent>
            <WorkflowSettingsForm requireReview={workflow.requireReview} publishOnApprove={workflow.publishOnApprove} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle as="h2">Comments</CardTitle>
            <CardDescription>Whether readers can comment and what gets reviewed first.</CardDescription>
          </CardHeader>
          <CardContent>
            <CommentSettingsForm
              enabled={comments.enabled}
              moderation={comments.moderation}
              maxLinks={comments.maxLinks}
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle as="h2">Analytics</CardTitle>
            <CardDescription>Privacy-friendly traffic statistics.</CardDescription>
          </CardHeader>
          <CardContent>
            <AnalyticsSettingsForm enabled={analytics.enabled} />
          </CardContent>
        </Card>
      </div>
    </>
  );
}
