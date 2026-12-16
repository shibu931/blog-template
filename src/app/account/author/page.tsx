import { redirect } from "next/navigation";
import { Suspense } from "react";
import { FormSkeleton } from "@/components/shared/auth-card";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { getOwnAuthorProfile } from "@/modules/authors";
import { AuthorProfileForm } from "@/modules/authors/components/author-profile-form";
import { getAuth } from "@/modules/auth";

export default function AuthorProfilePage() {
  return (
    <section className="flex flex-col gap-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Author profile</h1>
        <p className="text-sm text-muted-foreground">What readers see about you on your posts.</p>
      </div>
      <Separator />
      <Suspense fallback={<FormSkeleton fields={4} />}>
        <Content />
      </Suspense>
    </section>
  );
}

async function Content() {
  const auth = await getAuth();
  if (!auth) redirect("/sign-in?next=/account/author");
  const profile = await getOwnAuthorProfile(auth.actor);
  if (!profile) {
    return (
      <p className="text-sm text-muted-foreground">Your role can&apos;t write posts, so there is no author profile.</p>
    );
  }
  return (
    <div className="flex flex-col gap-6">
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        {profile.verified ? <Badge>Verified</Badge> : <Badge variant="outline">Not verified</Badge>}
        {profile.followerCount.toLocaleString("en-US")} {profile.followerCount === 1 ? "follower" : "followers"}
      </p>
      <AuthorProfileForm profile={profile} />
    </div>
  );
}
