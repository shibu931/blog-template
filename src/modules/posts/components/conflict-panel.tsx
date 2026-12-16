"use client";

import { diffWords } from "diff";
import { useMemo, useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { documentToPlainText, type PostDocument } from "@/editor/document";

export interface LatestPost {
  version: number;
  title: string;
  subtitle: string;
  excerpt: string;
  doc: PostDocument;
}

/** Shown when a save was refused because the post changed since the editor opened it. */
export function ConflictPanel({
  mine,
  latest,
  busy,
  onReload,
  onOverwrite,
}: {
  mine: { title: string; doc: PostDocument };
  latest: LatestPost | null;
  busy: boolean;
  onReload: () => void;
  onOverwrite: () => void;
}) {
  const [compare, setCompare] = useState(false);
  const parts = useMemo(
    () => (compare && latest ? diffWords(documentToPlainText(latest.doc), documentToPlainText(mine.doc)) : []),
    [compare, latest, mine.doc],
  );

  return (
    <Alert variant="destructive" role="alert" data-testid="conflict-panel">
      <AlertTitle>This post was changed somewhere else</AlertTitle>
      <AlertDescription className="flex flex-col gap-3">
        <p>Someone saved a newer version while you were editing. Your changes are still here and have not been lost.</p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => setCompare((v) => !v)} disabled={!latest}>
            {compare ? "Hide comparison" : "Compare"}
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={onReload} disabled={busy || !latest}>
            Discard mine and load the latest
          </Button>
          <Button type="button" size="sm" onClick={onOverwrite} disabled={busy || !latest}>
            Keep mine and overwrite
          </Button>
        </div>
        {compare && latest && (
          <div className="max-h-64 overflow-auto rounded-md border bg-background p-3 text-sm whitespace-pre-wrap text-foreground">
            <p className="mb-2 text-xs text-muted-foreground">
              Latest saved version → your version. <del>Removed</del> and <ins>added</ins> text is marked.
            </p>
            {latest.title !== mine.title && (
              <p className="mb-2">
                Title: <del>{latest.title}</del> <ins>{mine.title}</ins>
              </p>
            )}
            {parts.map((p, i) =>
              p.added ? (
                <ins key={i}>{p.value}</ins>
              ) : p.removed ? (
                <del key={i}>{p.value}</del>
              ) : (
                <span key={i}>{p.value}</span>
              ),
            )}
          </div>
        )}
      </AlertDescription>
    </Alert>
  );
}
