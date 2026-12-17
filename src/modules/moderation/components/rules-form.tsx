"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, FieldContent, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { updateModerationSettingsAction } from "@/modules/settings/actions";

interface Rules {
  enabled: boolean;
  mediumThreshold: number;
  highThreshold: number;
  duplicateSimilarity: number;
  thinContentWords: number;
  blockedPhrases: string[];
}

export function RulesForm({ initial }: { initial: Rules }) {
  const [enabled, setEnabled] = useState(initial.enabled);
  const [medium, setMedium] = useState(String(initial.mediumThreshold));
  const [high, setHigh] = useState(String(initial.highThreshold));
  const [similarity, setSimilarity] = useState(String(Math.round(initial.duplicateSimilarity * 100)));
  const [thin, setThin] = useState(String(initial.thinContentWords));
  const [phrases, setPhrases] = useState(initial.blockedPhrases.join("\n"));
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const ids = { enabled: useId(), medium: useId(), high: useId(), sim: useId(), thin: useId(), phrases: useId() };

  const save = () =>
    start(async () => {
      setError(null);
      const res = await updateModerationSettingsAction({
        enabled,
        mediumThreshold: Number(medium),
        highThreshold: Number(high),
        duplicateSimilarity: Number(similarity) / 100,
        thinContentWords: Number(thin),
        blockedPhrases: phrases
          .split("\n")
          .map((p) => p.trim())
          .filter(Boolean),
      });
      if (!res.ok) {
        setError(res.error.fieldErrors?.highThreshold?.[0] ?? res.error.message);
        return void toast.error(res.error.message);
      }
      toast.success("Rules saved.");
      router.refresh();
    });

  return (
    <div className="flex max-w-xl flex-col gap-5">
      <Field orientation="horizontal">
        <Switch id={ids.enabled} checked={enabled} onCheckedChange={setEnabled} />
        <FieldContent>
          <FieldLabel htmlFor={ids.enabled}>Analyse content automatically</FieldLabel>
          <FieldDescription>
            When off, only reader reports reach the queue. Nothing is ever rejected automatically.
          </FieldDescription>
        </FieldContent>
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor={ids.medium}>Review from score</FieldLabel>
          <Input
            id={ids.medium}
            type="number"
            min={5}
            max={95}
            value={medium}
            onChange={(e) => setMedium(e.target.value)}
          />
          <FieldDescription>0–100. Items at or above this appear in the queue.</FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor={ids.high}>High priority from score</FieldLabel>
          <Input
            id={ids.high}
            type="number"
            min={10}
            max={100}
            value={high}
            onChange={(e) => setHigh(e.target.value)}
          />
          <FieldDescription>New comments at or above this are held until reviewed.</FieldDescription>
          {error && <FieldError>{error}</FieldError>}
        </Field>
        <Field>
          <FieldLabel htmlFor={ids.sim}>Near-duplicate similarity (%)</FieldLabel>
          <Input
            id={ids.sim}
            type="number"
            min={50}
            max={95}
            value={similarity}
            onChange={(e) => setSimilarity(e.target.value)}
          />
          <FieldDescription>Share of matching 5-word phrases that counts as a copy.</FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor={ids.thin}>Thin article below (words)</FieldLabel>
          <Input
            id={ids.thin}
            type="number"
            min={20}
            max={1000}
            value={thin}
            onChange={(e) => setThin(e.target.value)}
          />
        </Field>
      </div>
      <Field>
        <FieldLabel htmlFor={ids.phrases}>Extra spam phrases</FieldLabel>
        <Textarea id={ids.phrases} rows={5} value={phrases} onChange={(e) => setPhrases(e.target.value)} />
        <FieldDescription>One per line, up to 100. Matched as whole words, ignoring case.</FieldDescription>
      </Field>
      <Button onClick={save} disabled={pending} className="self-start">
        {pending ? "Saving…" : "Save rules"}
      </Button>
    </div>
  );
}
