"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { deleteRedirectAction, saveRedirectAction } from "../actions";
import type { RedirectDTO } from "../manager";

export function RedirectForm() {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [permanent, setPermanent] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const ids = { from: useId(), to: useId(), perm: useId() };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      setError(null);
      const res = await saveRedirectAction({ from, to, type: permanent ? 301 : 302, enabled: true });
      if (!res.ok) {
        setError(res.error.fieldErrors?.to?.[0] ?? res.error.message);
        return void toast.error(res.error.message);
      }
      toast.success("Redirect added.");
      setFrom("");
      setTo("");
      router.refresh();
    });
  };

  return (
    <form onSubmit={submit} className="flex max-w-2xl flex-col gap-4" data-testid="redirect-form">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor={ids.from}>Old address</FieldLabel>
          <Input
            id={ids.from}
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            placeholder="/old-page"
            required
            maxLength={512}
          />
          <FieldDescription>A path on this site.</FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor={ids.to}>Send visitors to</FieldLabel>
          <Input
            id={ids.to}
            value={to}
            onChange={(e) => setTo(e.target.value)}
            placeholder="/content/new-page or https://…"
            required
            maxLength={512}
          />
          <FieldDescription>A path on this site or a full web address.</FieldDescription>
        </Field>
      </div>
      <Field orientation="horizontal">
        <Switch id={ids.perm} checked={permanent} onCheckedChange={setPermanent} />
        <div>
          <FieldLabel htmlFor={ids.perm}>Permanent (301)</FieldLabel>
          <FieldDescription>Turn off for a temporary (302) redirect.</FieldDescription>
        </div>
      </Field>
      {error && <FieldError>{error}</FieldError>}
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Adding…" : "Add redirect"}
        </Button>
      </div>
    </form>
  );
}

export function RedirectRow({ item }: { item: RedirectDTO }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  const toggle = () =>
    start(async () => {
      const res = await saveRedirectAction({
        id: item.id,
        from: item.from,
        to: item.to,
        type: item.type,
        enabled: !item.enabled,
      });
      if (!res.ok) return void toast.error(res.error.message);
      router.refresh();
    });
  const remove = () =>
    start(async () => {
      const res = await deleteRedirectAction({ id: item.id });
      if (!res.ok) return void toast.error(res.error.message);
      toast.success("Redirect deleted.");
      router.refresh();
    });
  return (
    <tr className="border-t align-top" data-testid="redirect-row">
      <td className="py-2 pr-4 font-mono text-xs break-all">{item.from}</td>
      <td className="py-2 pr-4 font-mono text-xs break-all">{item.to}</td>
      <td className="py-2 pr-4">
        <Badge variant={item.type === 301 ? "secondary" : "outline"}>{item.type}</Badge>
        {item.source === "slug_change" && <span className="ml-2 text-xs text-muted-foreground">automatic</span>}
      </td>
      <td className="py-2 pr-4 tabular-nums">{item.hits}</td>
      <td className="py-2 text-right whitespace-nowrap">
        <Button size="sm" variant="ghost" onClick={toggle} disabled={pending}>
          {item.enabled ? "Disable" : "Enable"}
        </Button>
        <Button size="sm" variant="ghost" onClick={remove} disabled={pending}>
          Delete
        </Button>
      </td>
    </tr>
  );
}
