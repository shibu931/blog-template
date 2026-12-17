export interface DiffPart {
  value: string;
  kind: "added" | "removed" | "same";
}

/**
 * Inline text diff: insertions highlighted, deletions struck through. Screen readers hear
 * "[added: …]" and "[removed: …]" since the colours carry no meaning for them.
 */
export function TextDiff({ parts, label }: { parts: DiffPart[]; label?: string }) {
  return (
    <div
      className="max-h-[36rem] overflow-auto rounded-md border p-4 text-sm leading-relaxed whitespace-pre-wrap"
      role={label ? "region" : undefined}
      aria-label={label}
    >
      {parts.map((part, i) =>
        part.kind === "added" ? (
          <ins key={i} className="bg-primary/15 no-underline decoration-primary underline-offset-2">
            <span className="sr-only">[added: </span>
            {part.value}
            <span className="sr-only">]</span>
          </ins>
        ) : part.kind === "removed" ? (
          <del key={i} className="bg-destructive/15 text-muted-foreground">
            <span className="sr-only">[removed: </span>
            {part.value}
            <span className="sr-only">]</span>
          </del>
        ) : (
          <span key={i}>{part.value}</span>
        ),
      )}
    </div>
  );
}
