import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { AuthCard, FormSkeleton } from "@/components/shared/auth-card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { safeRedirectPath } from "@/lib/safe-redirect";
import { getAuth } from "@/modules/auth";
import { SignInForm } from "@/modules/auth/components/sign-in-form";
import { getSettings } from "@/modules/settings";

export const metadata: Metadata = { title: "Sign in" };

export default function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  return (
    <AuthCard title="Sign in" description="Welcome back.">
      <Suspense fallback={<FormSkeleton />}>
        <SignInContent searchParams={searchParams} />
      </Suspense>
    </AuthCard>
  );
}

async function SignInContent({ searchParams }: Pick<PageProps<"/sign-in">, "searchParams">) {
  const params = await searchParams;
  const next = typeof params.next === "string" ? safeRedirectPath(params.next) : undefined;
  if (await getAuth()) redirect(next ?? "/account");
  const { registrationOpen } = await getSettings("auth");

  return (
    <div className="flex flex-col gap-6">
      {params.reset === "1" ? (
        <Alert>
          <AlertDescription>Your password was changed. Sign in with the new password.</AlertDescription>
        </Alert>
      ) : null}
      <SignInForm next={next} registrationOpen={registrationOpen} />
    </div>
  );
}
