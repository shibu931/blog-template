import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { AuthCard, FormSkeleton } from "@/components/shared/auth-card";
import { safeRedirectPath } from "@/lib/safe-redirect";
import { getAuth } from "@/modules/auth";
import { SignUpForm } from "@/modules/auth/components/sign-up-form";
import { getSettings } from "@/modules/settings";

export const metadata: Metadata = { title: "Create account" };

export default function SignUpPage({ searchParams }: PageProps<"/sign-up">) {
  return (
    <AuthCard title="Create an account" description="Comment, like and bookmark articles.">
      <Suspense fallback={<FormSkeleton fields={4} />}>
        <SignUpContent searchParams={searchParams} />
      </Suspense>
    </AuthCard>
  );
}

async function SignUpContent({ searchParams }: Pick<PageProps<"/sign-up">, "searchParams">) {
  const params = await searchParams;
  const next = typeof params.next === "string" ? safeRedirectPath(params.next) : undefined;
  if (await getAuth()) redirect(next ?? "/account");

  const { registrationOpen } = await getSettings("auth");
  if (!registrationOpen) {
    return (
      <p className="text-sm text-muted-foreground">
        Registration is currently closed.{" "}
        <Link href="/sign-in" className="text-foreground underline underline-offset-4">
          Sign in
        </Link>{" "}
        if you already have an account.
      </p>
    );
  }
  return <SignUpForm next={next} />;
}
