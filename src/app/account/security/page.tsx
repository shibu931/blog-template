import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { FormSkeleton } from "@/components/shared/auth-card";
import { Skeleton } from "@/components/shared/skeleton";
import { Separator } from "@/components/ui/separator";
import { getAuth } from "@/modules/auth";
import { ChangePasswordForm } from "@/modules/auth/components/change-password-form";
import { SessionsList } from "@/modules/auth/components/sessions-list";
import { listUserSessions } from "@/modules/sessions";

export const metadata: Metadata = { title: "Security" };

export default function SecurityPage() {
  return (
    <div className="flex flex-col gap-10">
      <section className="flex flex-col gap-6">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Password</h1>
          <p className="text-sm text-muted-foreground">Changing it signs you out on all other devices.</p>
        </div>
        <Separator />
        <Suspense fallback={<FormSkeleton />}>
          <PasswordSection />
        </Suspense>
      </section>
      <section className="flex flex-col gap-6">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">Sessions</h2>
          <p className="text-sm text-muted-foreground">Devices currently signed in to your account.</p>
        </div>
        <Separator />
        <Suspense fallback={<Skeleton className="h-20 w-full" />}>
          <SessionsSection />
        </Suspense>
      </section>
    </div>
  );
}

async function PasswordSection() {
  if (!(await getAuth())) redirect("/sign-in?next=/account/security");
  return <ChangePasswordForm />;
}

async function SessionsSection() {
  const auth = await getAuth();
  if (!auth) redirect("/sign-in?next=/account/security");
  const sessions = await listUserSessions(auth.user.id);
  return (
    <SessionsList
      sessions={sessions.map((s) => ({
        id: s.id,
        userAgent: s.userAgent,
        ipPrefix: s.ipPrefix,
        createdAt: s.createdAt.toISOString(),
        lastUsedAt: s.lastUsedAt.toISOString(),
        current: s.id === auth.session.id,
      }))}
    />
  );
}
