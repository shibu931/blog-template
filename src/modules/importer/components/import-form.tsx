"use client";

import { ClipboardPaste, Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldContent, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { detectSourceAction, runImportAction } from "../actions";
import { EXTRACTION_MODES, MODE_LABELS, type DetectedSource, type ExtractionMode, type ImportDTO } from "../shared";
import { formatTimestamp, ImportResult } from "./import-result";

const AUTO = "auto-source";

interface SourceOption {
  id: string;
  name: string;
  domain: string;
}

export function ImportForm({ sources }: { sources: SourceOption[] }) {
  const [url, setUrl] = useState("");
  const [detected, setDetected] = useState<DetectedSource | null>(null);
  const [detectError, setDetectError] = useState<string | null>(null);
  const [detecting, setDetecting] = useState(false);
  const [mode, setMode] = useState<ExtractionMode>("auto");
  const [sourceId, setSourceId] = useState<string>(AUTO);
  const [opts, setOpts] = useState({
    extractMetadata: true,
    detectDuplicates: true,
    detectMultipart: true,
    integrityChecks: true,
    refresh: false,
  });
  const [result, setResult] = useState<ImportDTO | null>(null);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [now, setNow] = useState(0);
  const [pending, start] = useTransition();
  const router = useRouter();
  const ids = {
    url: useId(),
    mode: useId(),
    source: useId(),
    meta: useId(),
    dup: useId(),
    multi: useId(),
    integrity: useId(),
    refresh: useId(),
  };
  const requestSeq = useRef(0);

  const changeUrl = (value: string) => {
    setUrl(value);
    if (!value.trim()) {
      requestSeq.current++;
      setDetected(null);
      setDetectError(null);
      setDetecting(false);
    }
  };

  // Source detection as the address is typed (debounced); purely informative.
  useEffect(() => {
    const value = url.trim();
    if (!value) return;
    const seq = ++requestSeq.current;
    const timer = setTimeout(async () => {
      setDetecting(true);
      const res = await detectSourceAction({ url: value });
      if (seq !== requestSeq.current) return;
      setDetecting(false);
      if (res.ok) {
        setDetected(res.data);
        setDetectError(null);
      } else {
        setDetected(null);
        setDetectError(res.error.fieldErrors?.url?.[0] ?? res.error.message);
      }
    }, 450);
    return () => clearTimeout(timer);
  }, [url]);

  // Elapsed-time display while an import runs (ticks only; the start time is set on submit).
  useEffect(() => {
    if (!pending) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [pending]);
  const elapsed = startedAt ? Math.max(0, Math.round((now - startedAt) / 1000)) : 0;

  const paste = async () => {
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (!text) return void toast.error("The clipboard is empty.");
      changeUrl(text);
    } catch {
      toast.error("The browser did not allow reading the clipboard. Paste with Ctrl+V instead.");
    }
  };

  const submit = (address = url) => {
    const t0 = Date.now();
    setStartedAt(t0);
    setNow(t0);
    start(async () => {
      setResult(null);
      const res = await runImportAction({
        url: address.trim(),
        refresh: opts.refresh,
        options: {
          mode,
          sourceId: sourceId === AUTO ? null : sourceId,
          extractMetadata: opts.extractMetadata,
          detectDuplicates: opts.detectDuplicates,
          detectMultipart: opts.detectMultipart,
          integrityChecks: opts.integrityChecks,
        },
      });
      if (!res.ok) {
        setDetectError(res.error.fieldErrors?.url?.[0] ?? res.error.message);
        return void toast.error(res.error.message);
      }
      setResult(res.data);
      if (res.data.status === "extracted") toast.success("Story extracted. Review it below.");
      else if (res.data.status === "needs_choice")
        toast.warning("Nothing was imported: the archive offered a different page or capture.");
      else toast.error("The import failed. See the reason below.");
      router.refresh();
    });
  };

  /** A chosen alternative capture or another part: fill the address in; importing stays a separate click. */
  const useAddress = (next: string) => {
    changeUrl(next);
    setResult(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
    toast.info("Address filled in. Check it, then select Import.");
  };

  const toggle = (key: keyof typeof opts) => (v: boolean) => setOpts((o) => ({ ...o, [key]: v }));

  return (
    <div className="flex flex-col gap-6">
      <form
        className="flex flex-col gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        aria-busy={pending}
      >
        <Field>
          <FieldLabel htmlFor={ids.url}>Story address</FieldLabel>
          <div className="flex gap-2">
            <Input
              id={ids.url}
              type="url"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              placeholder="https://web.archive.org/web/20200815031059/https://example.com/story-part-1/"
              value={url}
              onChange={(e) => changeUrl(e.target.value)}
              aria-invalid={!!detectError}
              aria-describedby={`${ids.url}-help`}
              maxLength={2048}
              required
            />
            <Button type="button" variant="outline" onClick={paste} aria-label="Paste address from clipboard">
              <ClipboardPaste aria-hidden />
              <span className="hidden sm:inline">Paste</span>
            </Button>
          </div>
          <FieldDescription id={`${ids.url}-help`}>
            A Wayback Machine snapshot, or a page on a site you registered as an authorized source. Only this one
            address is fetched.
          </FieldDescription>
          {detectError && <FieldError>{detectError}</FieldError>}
        </Field>

        <div aria-live="polite" className="min-h-6 text-sm" data-testid="source-preview">
          {detecting ? (
            <span className="text-muted-foreground">Checking the address…</span>
          ) : detected ? (
            <div className="rounded-lg border p-3">
              <p className="font-medium">
                {detected.kind === "wayback" ? "Internet Archive snapshot" : "Authorized original site"}
                {detected.sourceName && (
                  <span className="font-normal text-muted-foreground"> · profile: {detected.sourceName}</span>
                )}
              </p>
              <p className="break-all text-muted-foreground">
                {detected.originalUrl}
                {detected.snapshotTimestamp && <> · captured {formatTimestamp(detected.snapshotTimestamp)}</>}
              </p>
            </div>
          ) : null}
        </div>

        <fieldset className="grid gap-4 rounded-lg border p-4 sm:grid-cols-2">
          <legend className="px-1 text-sm font-medium">Import settings</legend>
          <Field>
            <FieldLabel htmlFor={ids.mode}>Extraction mode</FieldLabel>
            <Select value={mode} onValueChange={(v) => setMode(v as ExtractionMode)}>
              <SelectTrigger id={ids.mode}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {EXTRACTION_MODES.map((m) => (
                  <SelectItem key={m} value={m}>
                    {MODE_LABELS[m]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel htmlFor={ids.source}>Source profile</FieldLabel>
            <Select value={sourceId} onValueChange={setSourceId}>
              <SelectTrigger id={ids.source}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={AUTO}>Match by site address</SelectItem>
                {sources.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name} ({s.domain})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FieldDescription>
              <Link href="/admin/importer/sources" className="underline">
                Manage source profiles
              </Link>
            </FieldDescription>
          </Field>
          {(
            [
              [
                "extractMetadata",
                ids.meta,
                "Extract metadata",
                "Title, author, dates, category and tags as the page states them.",
              ],
              ["detectDuplicates", ids.dup, "Detect duplicates", "Compare with every post and earlier import."],
              [
                "detectMultipart",
                ids.multi,
                "Detect multi-part stories",
                "Part numbers and links to other parts (never fetched automatically).",
              ],
              [
                "integrityChecks",
                ids.integrity,
                "Run integrity checks",
                "Warn about cut-off, partial or garbled text.",
              ],
              ["refresh", ids.refresh, "Download again", "Ignore a copy fetched in the last 24 hours."],
            ] as const
          ).map(([key, id, label, help]) => (
            <Field key={key} orientation="horizontal">
              <Switch id={id} checked={opts[key]} onCheckedChange={toggle(key)} />
              <FieldContent>
                <FieldLabel htmlFor={id}>{label}</FieldLabel>
                <FieldDescription>{help}</FieldDescription>
              </FieldContent>
            </Field>
          ))}
        </fieldset>

        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={pending || !url.trim() || !!detectError}>
            {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
            {pending ? "Importing…" : "Import"}
          </Button>
          {pending && (
            <p role="status" className="text-sm text-muted-foreground">
              Retrieving the page and extracting the story ({elapsed}s). Archive requests can take up to half a minute.
            </p>
          )}
        </div>
      </form>

      {result && (
        <section aria-label="Import result" className="flex flex-col gap-4 rounded-lg border p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">{result.metadata?.title ?? "Import result"}</h2>
            <Button asChild variant="outline" size="sm">
              <Link href={`/admin/importer/${result.id}`}>Open details</Link>
            </Button>
          </div>
          {result.status === "extracted" && (
            <Alert>
              <AlertDescription>
                Saved to the import history for review. Nothing has been published or added to the site.
              </AlertDescription>
            </Alert>
          )}
          <ImportResult item={result} onUseAddress={useAddress} />
        </section>
      )}
    </div>
  );
}
