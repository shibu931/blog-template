import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/shared/page-header";
import { RelativeTime } from "@/components/shared/relative-time";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateTime, formatNumber } from "@/lib/format";
import { listAuditLogs } from "@/modules/audit";
import { can, canGrantRole, getRole, outranks } from "@/modules/rbac";
import { getUserForAdmin } from "@/modules/users";
import { requireAdminPage } from "../../_lib/guard";
import { roleOptions } from "../_lib";
import { StatusBadge } from "../user-badges";
import { UserActions } from "./_components/user-actions";

export const metadata: Metadata = { title: "User" };

export default async function UserDetailPage({ params }: PageProps<"/admin/users/[id]">) {
  const { actor } = await requireAdminPage("user.read");
  const { id } = await params;
  const detail = await getUserForAdmin(actor, id);
  if (!detail) notFound();
  const { user, activeSessions } = detail;

  const [targetRole, roles, recent] = await Promise.all([
    getRole(user.roleKey),
    roleOptions(),
    can(actor, "audit.read") ? listAuditLogs(actor, { targetType: "user", targetId: user.id, limit: 10 }) : null,
  ]);

  // UI hints only; the services enforce the same rules on every action.
  const isSelf = actor.userId === user.id;
  const outranksTarget = !targetRole || outranks(actor, targetRole.rank);
  const canManage = !isSelf && outranksTarget && can(actor, "user.manage");
  const canSuspend = !isSelf && outranksTarget && can(actor, "user.suspend");
  const grantable = await Promise.all(
    roles.map(async (r) => {
      const role = await getRole(r.key);
      if (!role || !canGrantRole(actor, { rank: role.rank, permissions: [...role.permissions] })) return null;
      if (role.key === "admin" && !can(actor, "admin.manage")) return null;
      return { key: r.key, name: r.name };
    }),
  );

  return (
    <>
      <PageHeader
        title={user.name}
        description={`@${user.username}`}
        actions={
          can(actor, "audit.read") && (
            <Button variant="outline" size="sm" asChild>
              <Link href={`/admin/audit-log?targetType=user&targetId=${user.id}`}>Activity in audit log</Link>
            </Button>
          )
        }
      />

      <Card>
        <CardHeader>
          <CardTitle as="h2">Account</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[10rem_1fr]">
            <dt className="text-muted-foreground">Email</dt>
            <dd className="break-all">{user.email}</dd>
            <dt className="text-muted-foreground">Role</dt>
            <dd>
              <Badge variant="secondary">{targetRole?.name ?? user.roleKey}</Badge>
            </dd>
            <dt className="text-muted-foreground">Status</dt>
            <dd className="flex flex-col gap-1">
              <StatusBadge status={user.status} />
              {user.suspension && (
                <span className="text-muted-foreground">
                  {user.suspension.reason} · since {formatDateTime(user.suspension.at)}
                  {user.suspension.until ? ` · until ${formatDateTime(user.suspension.until)}` : " · until reinstated"}
                </span>
              )}
            </dd>
            <dt className="text-muted-foreground">Joined</dt>
            <dd>{formatDateTime(user.createdAt)}</dd>
            <dt className="text-muted-foreground">Last sign-in</dt>
            <dd>{user.lastLoginAt ? <RelativeTime date={user.lastLoginAt} /> : "Never"}</dd>
            <dt className="text-muted-foreground">Active sessions</dt>
            <dd>{formatNumber(activeSessions)}</dd>
          </dl>
        </CardContent>
      </Card>

      {isSelf ? (
        <p className="text-sm text-muted-foreground">
          This is your account. Change your own details in{" "}
          <Link href="/account" className="underline underline-offset-4">
            your profile
          </Link>
          .
        </p>
      ) : canManage || canSuspend ? (
        <UserActions
          userId={user.id}
          userName={user.name}
          roleKey={user.roleKey}
          suspended={user.status === "suspended"}
          grantableRoles={grantable.filter((r) => r !== null)}
          canManage={canManage}
          canSuspend={canSuspend}
        />
      ) : (
        <p className="text-sm text-muted-foreground">You can view this user but not change them.</p>
      )}

      {recent && (
        <Card>
          <CardHeader>
            <CardTitle as="h2">Recent activity on this account</CardTitle>
          </CardHeader>
          <CardContent>
            {recent.items.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing recorded yet.</p>
            ) : (
              <ul className="divide-y text-sm">
                {recent.items.map((e) => (
                  <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <code className="text-xs">{e.action}</code>
                    <RelativeTime date={e.at} className="text-muted-foreground" />
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      )}
    </>
  );
}
