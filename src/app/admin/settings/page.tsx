import type { Metadata } from "next";
import { PageHeader } from "@/components/shared/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getSettings } from "@/modules/settings";
import { requireAdminPage } from "../_lib/guard";
import { AuthSettingsForm } from "./auth-settings-form";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  await requireAdminPage("settings.site");
  const auth = await getSettings("auth");

  return (
    <>
      <PageHeader title="Settings" description="Site-wide options. Every change is recorded in the audit log." />
      <Card className="max-w-2xl">
        <CardHeader>
          <CardTitle as="h2">Registration</CardTitle>
          <CardDescription>Who can create an account.</CardDescription>
        </CardHeader>
        <CardContent>
          <AuthSettingsForm registrationOpen={auth.registrationOpen} />
        </CardContent>
      </Card>
    </>
  );
}
