import { redirect } from "next/navigation";
import { Suspense } from "react";
import { FormSkeleton } from "@/components/shared/auth-card";
import { Separator } from "@/components/ui/separator";
import { getAuth } from "@/modules/auth";
import { getEditorMode } from "@/modules/users";
import { PreferencesForm } from "@/modules/users/components/preferences-form";

export default function PreferencesPage() {
  return (
    <section className="flex flex-col gap-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Preferences</h1>
        <p className="text-sm text-muted-foreground">How the tools work for you.</p>
      </div>
      <Separator />
      <Suspense fallback={<FormSkeleton fields={1} />}>
        <Content />
      </Suspense>
    </section>
  );
}

async function Content() {
  const auth = await getAuth();
  if (!auth) redirect("/sign-in?next=/account/preferences");
  return <PreferencesForm editorMode={await getEditorMode(auth.user.id)} />;
}
