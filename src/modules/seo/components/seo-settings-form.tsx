"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, FieldContent, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { updateSeoSettingsAction } from "@/modules/settings/actions";

interface Seo {
  allowIndexing: boolean;
  extraDisallow: string[];
  sameAs: string[];
}

const lines = (s: string) =>
  s
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

export function SeoSettingsForm({ initial }: { initial: Seo }) {
  const [allow, setAllow] = useState(initial.allowIndexing);
  const [disallow, setDisallow] = useState(initial.extraDisallow.join("\n"));
  const [sameAs, setSameAs] = useState(initial.sameAs.join("\n"));
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const ids = { allow: useId(), disallow: useId(), sameAs: useId() };

  const save = () =>
    start(async () => {
      setError(null);
      const res = await updateSeoSettingsAction({
        allowIndexing: allow,
        extraDisallow: lines(disallow),
        sameAs: lines(sameAs),
      });
      if (!res.ok) {
        setError(res.error.message);
        return void toast.error(res.error.message);
      }
      toast.success("SEO settings saved.");
      router.refresh();
    });

  return (
    <div className="flex max-w-xl flex-col gap-5">
      <Field orientation="horizontal">
        <Switch id={ids.allow} checked={allow} onCheckedChange={setAllow} />
        <FieldContent>
          <FieldLabel htmlFor={ids.allow}>Let search engines index the site</FieldLabel>
          <FieldDescription>Turn off while testing: robots.txt then disallows everything.</FieldDescription>
        </FieldContent>
      </Field>
      <Field>
        <FieldLabel htmlFor={ids.disallow}>Extra paths to keep crawlers out of</FieldLabel>
        <Textarea
          id={ids.disallow}
          rows={3}
          value={disallow}
          onChange={(e) => setDisallow(e.target.value)}
          placeholder="/private"
        />
        <FieldDescription>
          One per line, starting with /. The admin, account, API and search paths are always blocked.
        </FieldDescription>
      </Field>
      <Field>
        <FieldLabel htmlFor={ids.sameAs}>Your profiles elsewhere</FieldLabel>
        <Textarea
          id={ids.sameAs}
          rows={3}
          value={sameAs}
          onChange={(e) => setSameAs(e.target.value)}
          placeholder="https://…"
        />
        <FieldDescription>One https address per line; listed in the site&apos;s structured data.</FieldDescription>
      </Field>
      {error && <FieldError>{error}</FieldError>}
      <div>
        <Button onClick={save} disabled={pending}>
          {pending ? "Saving…" : "Save settings"}
        </Button>
      </div>
    </div>
  );
}
