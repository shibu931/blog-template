"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { setRightsAction } from "../actions";
import {
  isPublishableRights,
  RIGHTS_HELP,
  RIGHTS_LABELS,
  RIGHTS_REQUIREMENTS,
  RIGHTS_STATUSES,
  type ImportDTO,
  type RightsStatus,
} from "../shared";

/** Provenance and rights of one import; decides whether a draft made from it may be published. */
export function RightsPanel({ item, verifiedByName }: { item: ImportDTO; verifiedByName: string | null }) {
  const [status, setStatus] = useState<RightsStatus>(item.rights.status);
  const [holder, setHolder] = useState(item.rights.holder);
  const [reference, setReference] = useState(item.rights.reference);
  const [scope, setScope] = useState(item.rights.scope);
  const [notes, setNotes] = useState(item.rights.notes);
  const [errors, setErrors] = useState<Record<string, string[] | undefined>>({});
  const [livePublic, setLivePublic] = useState(false);
  const [pending, start] = useTransition();
  const router = useRouter();
  const base = useId();
  const id = (k: string) => `${base}-${k}`;
  const need = RIGHTS_REQUIREMENTS[status];
  const err = (k: string) => errors[k]?.[0];

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      const res = await setRightsAction({ id: item.id, status, holder, reference, scope, notes });
      if (!res.ok) {
        setErrors(res.error.fieldErrors ?? {});
        return void toast.error(res.error.message);
      }
      setErrors({});
      setLivePublic(res.data.livePublic);
      toast.success(`Rights saved: ${RIGHTS_LABELS[res.data.item.rights.status]}.`);
      if (res.data.unscheduled) toast.warning("The draft was scheduled; it has been taken off the schedule.");
      router.refresh();
    });
  };

  const saved = item.rights.status;
  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">Rights and provenance</CardTitle>
        <CardDescription>
          {item.postId
            ? isPublishableRights(saved)
              ? "The draft from this import may be published."
              : "Publishing the draft from this import is blocked until the rights are verified."
            : "Drafts can be created at any status; publishing needs a verified status."}
          {item.rights.verifiedAt && (
            <>
              {" "}
              Verified by {verifiedByName ?? "a former user"} on{" "}
              {new Date(item.rights.verifiedAt).toLocaleDateString("en-GB", { dateStyle: "medium" })}.
            </>
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {livePublic && item.postId && (
          <Alert variant="destructive">
            <AlertTitle>The draft is already public</AlertTitle>
            <AlertDescription>
              Publishing is no longer allowed, but the post stays online until it is archived.{" "}
              <Link href={`/admin/posts/${item.postId}`} className="underline underline-offset-4">
                Open the post
              </Link>{" "}
              to archive it.
            </AlertDescription>
          </Alert>
        )}
        <form onSubmit={save} noValidate>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor={id("status")}>Rights status</FieldLabel>
              <Select value={status} onValueChange={(v) => setStatus(v as RightsStatus)}>
                <SelectTrigger id={id("status")} className="w-full sm:w-72">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {RIGHTS_STATUSES.map((s) => (
                    <SelectItem key={s} value={s}>
                      {RIGHTS_LABELS[s]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldDescription>{RIGHTS_HELP[status]}</FieldDescription>
            </Field>
            <Field data-invalid={!!err("holder") || undefined}>
              <FieldLabel htmlFor={id("holder")}>Rights holder{need?.holder ? " (required)" : ""}</FieldLabel>
              <Input
                id={id("holder")}
                value={holder}
                onChange={(e) => setHolder(e.target.value)}
                maxLength={200}
                aria-invalid={!!err("holder") || undefined}
              />
              {err("holder") && <FieldError>{err("holder")}</FieldError>}
            </Field>
            <Field data-invalid={!!err("reference") || undefined}>
              <FieldLabel htmlFor={id("reference")}>
                Evidence reference{need?.reference ? " (required)" : ""}
              </FieldLabel>
              <Input
                id={id("reference")}
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                maxLength={500}
                aria-invalid={!!err("reference") || undefined}
              />
              <FieldDescription>
                Where the permission, licence or verification is kept (email, contract, URL).
              </FieldDescription>
              {err("reference") && <FieldError>{err("reference")}</FieldError>}
            </Field>
            <Field>
              <FieldLabel htmlFor={id("scope")}>Permission scope</FieldLabel>
              <Input id={id("scope")} value={scope} onChange={(e) => setScope(e.target.value)} maxLength={500} />
            </Field>
            <Field>
              <FieldLabel htmlFor={id("notes")}>Notes</FieldLabel>
              <Textarea
                id={id("notes")}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                maxLength={2000}
                rows={3}
              />
            </Field>
            <div>
              <Button type="submit" size="sm" disabled={pending}>
                {pending ? "Saving…" : "Save rights"}
              </Button>
            </div>
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  );
}
