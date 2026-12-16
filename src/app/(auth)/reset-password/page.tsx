import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { AuthCard, FormSkeleton } from "@/components/shared/auth-card";
import { isResetTokenUsable } from "@/modules/auth";
import { ResetPasswordForm } from "@/modules/auth/components/reset-password-form";

export const metadata: Metadata = {
  title: "Set a new password",
  // The URL carries a secret token: never send it to other sites.
  referrer: "no-referrer",
};

export default function ResetPasswordPage({ searchParams }: PageProps<"/reset-password">) {
  return (
    <AuthCard title="Set a new password">
      <Suspense fallback={<FormSkeleton fields={1} />}>
        <ResetContent searchParams={searchParams} />
      </Suspense>
    </AuthCard>
  );
}

async function ResetContent({ searchParams }: Pick<PageProps<"/reset-password">, "searchParams">) {
  await connection(); // token checks compare against the current time
  const { token } = await searchParams;
  if (typeof token !== "string" || !(await isResetTokenUsable(token))) {
    return (
      <p className="text-sm text-muted-foreground">
        This link is invalid, has expired or was already used. Ask an administrator for a new one.
      </p>
    );
  }
  return <ResetPasswordForm token={token} />;
}
