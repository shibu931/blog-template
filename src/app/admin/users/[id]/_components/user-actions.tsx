"use client";

import { Check, Copy, KeyRound, LogOut, ShieldAlert, ShieldCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  changeUserRoleAction,
  issuePasswordResetLinkAction,
  revokeUserSessionsAction,
  suspendUserAction,
  unsuspendUserAction,
} from "@/modules/users/actions";
import { formatDateTime } from "@/lib/format";

export interface UserActionsProps {
  userId: string;
  userName: string;
  roleKey: string;
  suspended: boolean;
  /** Roles this admin may grant (server-computed; the server re-checks on submit). */
  grantableRoles: { key: string; name: string }[];
  canManage: boolean;
  canSuspend: boolean;
}

export function UserActions(props: UserActionsProps) {
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {props.canManage && <RoleCard {...props} />}
      {props.canSuspend && <SuspensionCard {...props} />}
      {props.canManage && <ResetLinkCard {...props} />}
      {props.canManage && <SessionsCard {...props} />}
    </div>
  );
}

function RoleCard({ userId, roleKey, grantableRoles }: UserActionsProps) {
  const [value, setValue] = useState(roleKey);
  const [isPending, startTransition] = useTransition();
  const router = useRouter();
  const id = useId();
  const options = grantableRoles.some((r) => r.key === roleKey)
    ? grantableRoles
    : [{ key: roleKey, name: `${roleKey} (current)` }, ...grantableRoles];

  const save = () =>
    startTransition(async () => {
      const result = await changeUserRoleAction({ userId, roleKey: value });
      if (!result.ok) return void toast.error(result.error.message);
      toast.success("Role changed. The user has been notified.");
      router.refresh();
    });

  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">Role</CardTitle>
        <CardDescription>Decides what this user can do. Changes apply within 30 seconds.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <Field className="flex-1">
          <FieldLabel htmlFor={id}>Role</FieldLabel>
          <Select value={value} onValueChange={setValue}>
            <SelectTrigger id={id}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {options.map((r) => (
                <SelectItem key={r.key} value={r.key}>
                  {r.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Button onClick={save} disabled={isPending || value === roleKey}>
          {isPending ? "Saving…" : "Change role"}
        </Button>
      </CardContent>
    </Card>
  );
}

function SuspensionCard({ userId, userName, suspended }: UserActionsProps) {
  const [reason, setReason] = useState("");
  const [until, setUntil] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const router = useRouter();
  const reasonId = useId();
  const untilId = useId();

  const suspend = () =>
    startTransition(async () => {
      setError(null);
      const result = await suspendUserAction({
        userId,
        reason,
        // A date means "suspended through that day (UTC)".
        until: until ? `${until}T23:59:59.999Z` : undefined,
      });
      if (!result.ok) {
        const field = result.error.fieldErrors;
        return setError(field?.reason?.[0] ?? field?.until?.[0] ?? result.error.message);
      }
      toast.success(`${userName} is suspended and signed out everywhere.`);
      setReason("");
      setUntil("");
      router.refresh();
    });

  const reinstate = () =>
    startTransition(async () => {
      const result = await unsuspendUserAction({ userId });
      if (!result.ok) return void toast.error(result.error.message);
      toast.success(`${userName} can sign in again.`);
      router.refresh();
    });

  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">Access</CardTitle>
        <CardDescription>
          {suspended
            ? "This account is suspended and cannot sign in."
            : "Suspending signs the user out everywhere and blocks sign-in."}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {suspended ? (
          <Button variant="outline" onClick={reinstate} disabled={isPending} className="self-start">
            <ShieldCheck aria-hidden />
            {isPending ? "Reinstating…" : "Reinstate account"}
          </Button>
        ) : (
          <>
            <Field data-invalid={error ? true : undefined}>
              <FieldLabel htmlFor={reasonId}>Reason</FieldLabel>
              <Textarea
                id={reasonId}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                maxLength={500}
                rows={2}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? `${reasonId}-error` : undefined}
              />
              {error && <FieldError id={`${reasonId}-error`}>{error}</FieldError>}
            </Field>
            <Field>
              <FieldLabel htmlFor={untilId}>Until (optional)</FieldLabel>
              <Input
                id={untilId}
                type="date"
                value={until}
                onChange={(e) => setUntil(e.target.value)}
                className="w-48"
              />
              <FieldDescription>Leave empty to suspend until reinstated.</FieldDescription>
            </Field>
            <Button variant="destructive" onClick={suspend} disabled={isPending} className="self-start">
              <ShieldAlert aria-hidden />
              {isPending ? "Suspending…" : "Suspend account"}
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function ResetLinkCard({ userId }: UserActionsProps) {
  const [link, setLink] = useState<{ url: string; expiresAt: Date } | null>(null);
  const [copied, setCopied] = useState(false);
  const [isPending, startTransition] = useTransition();
  const id = useId();

  const issue = () =>
    startTransition(async () => {
      const result = await issuePasswordResetLinkAction({ userId });
      if (!result.ok) return void toast.error(result.error.message);
      setCopied(false);
      setLink(result.data);
    });

  const copy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link.url);
      setCopied(true);
    } catch {
      toast.error("Copy failed. Select the link and copy it manually.");
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">Password reset</CardTitle>
        <CardDescription>
          Creates a one-time link (valid 30 minutes) to hand to the user privately. Any earlier link stops working.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {link && (
          <Alert>
            <KeyRound aria-hidden />
            <AlertTitle>Reset link created</AlertTitle>
            <AlertDescription className="flex w-full flex-col gap-2">
              <label htmlFor={id} className="sr-only">
                Reset link
              </label>
              <div className="flex w-full gap-2">
                <Input
                  id={id}
                  readOnly
                  value={link.url}
                  onFocus={(e) => e.currentTarget.select()}
                  className="font-mono text-xs"
                />
                <Button variant="outline" size="icon" onClick={copy} aria-label={copied ? "Copied" : "Copy link"}>
                  {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
                </Button>
              </div>
              <span>Expires {formatDateTime(link.expiresAt)}. It is shown only once.</span>
            </AlertDescription>
          </Alert>
        )}
        <Button variant="outline" onClick={issue} disabled={isPending} className="self-start">
          <KeyRound aria-hidden />
          {isPending ? "Creating…" : link ? "Create a new link" : "Create reset link"}
        </Button>
      </CardContent>
    </Card>
  );
}

function SessionsCard({ userId, userName }: UserActionsProps) {
  const [isPending, startTransition] = useTransition();
  const router = useRouter();
  const revoke = () =>
    startTransition(async () => {
      const result = await revokeUserSessionsAction({ userId });
      if (!result.ok) return void toast.error(result.error.message);
      toast.success(`Signed ${userName} out of ${result.data.revoked} session(s).`);
      router.refresh();
    });
  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">Sessions</CardTitle>
        <CardDescription>Sign this user out on every device. Their password stays the same.</CardDescription>
      </CardHeader>
      <CardContent>
        <Button variant="outline" onClick={revoke} disabled={isPending}>
          <LogOut aria-hidden />
          {isPending ? "Signing out…" : "Sign out everywhere"}
        </Button>
      </CardContent>
    </Card>
  );
}
