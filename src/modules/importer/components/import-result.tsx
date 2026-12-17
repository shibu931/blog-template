import Link from "next/link";
import type { ReactNode } from "react";
import { RelativeTime } from "@/components/shared/relative-time";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import {
  DUPLICATE_LABELS,
  METHOD_LABELS,
  RIGHTS_LABELS,
  STATUS_LABELS,
  waybackAddress,
  type ImportDTO,
  type ImportStatus,
} from "../shared";

/** Read-only presentation of one import (used on the Import page and the details page). */

const STATUS_VARIANT: Record<ImportStatus, "default" | "secondary" | "destructive" | "outline"> = {
  extracted: "default",
  drafted: "secondary",
  needs_choice: "outline",
  failed: "destructive",
};

export function StatusBadge({ status }: { status: ImportStatus }) {
  return <Badge variant={STATUS_VARIANT[status]}>{STATUS_LABELS[status]}</Badge>;
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 py-2 sm:grid-cols-[11rem_1fr]">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-sm break-words">{children}</dd>
    </div>
  );
}

const missing = <span className="text-muted-foreground">Not found on the page</span>;
const show = (v: string | number | null | undefined) => (v === null || v === undefined || v === "" ? missing : v);

export interface ImportResultProps {
  item: ImportDTO;
  /** Called with an address the Super Admin chose to import next (alternative snapshot or another part). */
  onUseAddress?: (url: string) => void;
}

export function ImportResult({ item, onUseAddress }: ImportResultProps) {
  const m = item.metadata;
  const ts = item.source?.snapshotTimestamp ?? null;
  const partAddress = (u: string) => (item.source?.kind === "wayback" && ts ? waybackAddress(u, ts) : u);
  const chooseButton = (url: string, label: string) =>
    onUseAddress ? (
      <button type="button" className="ml-2 text-sm font-medium underline" onClick={() => onUseAddress(url)}>
        {label}
      </button>
    ) : null;

  return (
    <div className="flex flex-col gap-5" data-testid="import-result">
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status={item.status} />
        {item.fromCache && <Badge variant="outline">Reused a copy fetched in the last 24 hours</Badge>}
        {item.method && (
          <span className="text-sm text-muted-foreground">Extracted with: {METHOD_LABELS[item.method]}</span>
        )}
        {item.method && (
          <span className="text-sm text-muted-foreground">· confidence {Math.round(item.confidence * 100)}%</span>
        )}
      </div>

      {item.error && (
        <Alert variant="destructive">
          <AlertTitle>{item.status === "needs_choice" ? "Nothing was imported" : "Import failed"}</AlertTitle>
          <AlertDescription>{item.error}</AlertDescription>
        </Alert>
      )}

      {item.alternatives.length > 0 && (
        <section aria-labelledby={`alt-${item.id}`} className="flex flex-col gap-2">
          <h3 id={`alt-${item.id}`} className="text-sm font-medium">
            Other captures you can choose
          </h3>
          <ul className="flex flex-col gap-1 text-sm">
            {item.alternatives.map((a) => (
              <li key={a.url} className="break-all">
                {formatTimestamp(a.timestamp)} — <span className="font-mono text-xs">{a.url}</span>
                {chooseButton(a.url, "Use this capture")}
              </li>
            ))}
          </ul>
        </section>
      )}

      {item.warnings.length > 0 && (
        <section aria-labelledby={`warn-${item.id}`} className="flex flex-col gap-2">
          <h3 id={`warn-${item.id}`} className="text-sm font-medium">
            Integrity checks
          </h3>
          <ul className="flex flex-col gap-1 text-sm" data-testid="import-warnings">
            {item.warnings.map((w) => (
              <li key={w.code}>⚠ {w.message}</li>
            ))}
          </ul>
        </section>
      )}

      {item.duplicates.length > 0 && (
        <section aria-labelledby={`dup-${item.id}`} className="flex flex-col gap-2">
          <h3 id={`dup-${item.id}`} className="text-sm font-medium">
            Possible duplicates ({item.duplicates.length})
          </h3>
          <p className="text-sm text-muted-foreground">
            Nothing is merged, replaced or deleted automatically. Review them before continuing.
          </p>
          <ul className="flex flex-col gap-1 text-sm" data-testid="import-duplicates">
            {item.duplicates.map((d) => (
              <li key={`${d.level}-${d.postId ?? d.importId}`}>
                <Badge variant="outline">{DUPLICATE_LABELS[d.level]}</Badge>{" "}
                {d.postId ? (
                  <Link href={`/admin/posts/${d.postId}`} className="underline">
                    {d.title || "Untitled post"}
                  </Link>
                ) : d.importId ? (
                  <Link href={`/admin/importer/${d.importId}`} className="underline">
                    {d.title || "Earlier import"}
                  </Link>
                ) : (
                  d.title
                )}
                {d.similarity < 1 && (
                  <span className="text-muted-foreground"> · {Math.round(d.similarity * 100)}% similar</span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {m && (
        <dl className="divide-y rounded-lg border px-4" data-testid="import-metadata">
          <Row label="Title">{show(m.title)}</Row>
          {m.subtitle && <Row label="Subtitle">{m.subtitle}</Row>}
          <Row label="Author">{show(m.author)}</Row>
          <Row label="Category">{m.category ? [m.category, m.subcategory].filter(Boolean).join(" › ") : missing}</Row>
          <Row label="Tags">{m.tags.length ? m.tags.join(", ") : missing}</Row>
          <Row label="Published">
            {m.publishedAt ? new Date(m.publishedAt).toLocaleDateString("en-GB", { dateStyle: "long" }) : missing}
          </Row>
          <Row label="Description">{show(m.description)}</Row>
          {(m.partNumber !== null || m.seriesTitle) && (
            <Row label="Series">
              {m.seriesTitle ?? "Untitled series"}
              {m.partNumber !== null && ` · part ${m.partNumber}`}
            </Row>
          )}
          {m.previousUrl && (
            <Row label="Previous part">
              <span className="font-mono text-xs break-all">{m.previousUrl}</span>
              {chooseButton(partAddress(m.previousUrl), "Use this address")}
            </Row>
          )}
          {m.nextUrl && (
            <Row label="Next part">
              <span className="font-mono text-xs break-all">{m.nextUrl}</span>
              {chooseButton(partAddress(m.nextUrl), "Use this address")}
            </Row>
          )}
          {m.relatedUrls.length > 0 && (
            <Row label="Other parts linked">
              <ul className="flex flex-col gap-1">
                {m.relatedUrls.map((u) => (
                  <li key={u}>
                    <span className="font-mono text-xs break-all">{u}</span>
                    {chooseButton(partAddress(u), "Use this address")}
                  </li>
                ))}
              </ul>
            </Row>
          )}
          <Row label="Length">
            {item.stats.words.toLocaleString("en-US")} words · {item.stats.paragraphs} paragraphs ·{" "}
            {item.stats.readingTimeMin} min read
          </Row>
        </dl>
      )}

      {item.source && (
        <dl className="divide-y rounded-lg border px-4" data-testid="import-provenance">
          <Row label="Source">
            {item.source.kind === "wayback" ? "Internet Archive snapshot" : "Authorized original site"}
          </Row>
          <Row label="Original address">
            <span className="font-mono text-xs break-all">{item.source.originalUrl}</span>
          </Row>
          {item.source.snapshotUrl && (
            <Row label="Snapshot">
              <a
                href={item.source.snapshotUrl}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="font-mono text-xs break-all underline"
              >
                {item.source.snapshotUrl}
              </a>
              {ts && <span className="block text-muted-foreground">Captured {formatTimestamp(ts)}</span>}
            </Row>
          )}
          <Row label="Source profile">
            {item.source.sourceName ?? <span className="text-muted-foreground">None (automatic extraction)</span>}
          </Row>
          <Row label="Rights">
            {RIGHTS_LABELS[item.rights.status]}
            {item.rights.holder && ` · holder: ${item.rights.holder}`}
          </Row>
          <Row label="Imported">
            <RelativeTime date={item.createdAt} />
            {item.attempts > 1 && ` · ${item.attempts} attempts`}
          </Row>
        </dl>
      )}
    </div>
  );
}

/** "20150601031059" → "1 June 2015, 03:10 UTC" (partial timestamps are padded). */
export function formatTimestamp(ts: string): string {
  const p = ts.padEnd(14, "0");
  const d = new Date(
    Date.UTC(+p.slice(0, 4), +p.slice(4, 6) - 1 || 0, +p.slice(6, 8) || 1, +p.slice(8, 10), +p.slice(10, 12)),
  );
  if (Number.isNaN(d.getTime())) return ts;
  return `${d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}, ${d.toISOString().slice(11, 16)} UTC`;
}
