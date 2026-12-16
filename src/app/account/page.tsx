import { redirect } from "next/navigation";
import { Suspense } from "react";
import { FormSkeleton } from "@/components/shared/auth-card";
import { Separator } from "@/components/ui/separator";
import { getAuth } from "@/modules/auth";
import { getRole } from "@/modules/rbac";
import { ProfileForm } from "@/modules/users/components/profile-form";

export default function AccountPage() {
  return (
    <section className="flex flex-col gap-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Profile</h1>
        <p className="text-sm text-muted-foreground">Your account details.</p>
      </div>
      <Separator />
      <Suspense fallback={<FormSkeleton fields={1} />}>
        <ProfileContent />
      </Suspense>
    </section>
  );
}

async function ProfileContent() {
  const auth = await getAuth();
  if (!auth) redirect("/sign-in?next=/account");
  const role = await getRole(auth.user.roleKey);

  return (
    <div className="flex flex-col gap-8">
      <dl className="grid max-w-md grid-cols-[8rem_1fr] gap-y-2 text-sm">
        <dt className="text-muted-foreground">Username</dt>
        <dd>{auth.user.username}</dd>
        <dt className="text-muted-foreground">Email</dt>
        <dd>{auth.user.email}</dd>
        <dt className="text-muted-foreground">Role</dt>
        <dd>{role?.name ?? auth.user.roleKey}</dd>
      </dl>
      <ProfileForm name={auth.user.name} />
    </div>
  );
}
