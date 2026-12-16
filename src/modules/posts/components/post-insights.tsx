"use client";

import { AlertTriangle, CheckCircle2, XCircle } from "lucide-react";
import { useMemo } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { analyzeDocument, type CheckLevel } from "@/editor/analysis";
import { localAssistant } from "@/editor/assistant";
import { documentToPlainText, type PostDocument } from "@/editor/document";

const ICONS: Record<CheckLevel, typeof CheckCircle2> = { ok: CheckCircle2, warn: AlertTriangle, error: XCircle };
const TONES: Record<CheckLevel, string> = {
  ok: "text-emerald-600 dark:text-emerald-400",
  warn: "text-amber-600 dark:text-amber-400",
  error: "text-destructive",
};
const LABELS: Record<CheckLevel, string> = { ok: "Passed", warn: "Suggestion", error: "Problem" };

export interface InsightsInput {
  doc: PostDocument;
  title: string;
  excerpt: string;
  slug: string;
  seo: { title: string; description: string; focusKeyword: string };
  hasCategory: boolean;
  tagCount: number;
}

/** Live checks, search-result preview and local writing statistics for the post being edited. */
export function PostInsights({ input }: { input: InsightsInput }) {
  const { doc, title, excerpt, slug, seo, hasCategory, tagCount } = input;
  const analysis = useMemo(
    () => analyzeDocument({ doc, title, excerpt, seo, hasCategory, tagCount }),
    [doc, title, excerpt, seo, hasCategory, tagCount],
  );
  const text = useMemo(() => documentToPlainText(doc), [doc]);
  const readability = useMemo(() => localAssistant.readability(text), [text]);
  const keywords = useMemo(() => localAssistant.keywords(text).keywords, [text]);

  const serpTitle = (seo.title || title || "Untitled").slice(0, 70);
  const serpDescription = (seo.description || excerpt || text).slice(0, 160);

  return (
    <div className="flex flex-col gap-6" data-testid="post-insights">
      <Card>
        <CardHeader>
          <CardTitle as="h2">Checks</CardTitle>
          <CardDescription>
            {analysis.wordCount.toLocaleString("en-US")} words · {analysis.readingTimeMin} min read
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="flex flex-col gap-2 text-sm">
            {analysis.checks.map((c) => {
              const Icon = ICONS[c.level];
              return (
                <li key={c.id} className="flex items-start gap-2" data-level={c.level}>
                  <Icon className={`mt-0.5 size-4 shrink-0 ${TONES[c.level]}`} aria-hidden />
                  <span>
                    <span className="sr-only">{LABELS[c.level]}: </span>
                    {c.message}
                  </span>
                </li>
              );
            })}
          </ul>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle as="h2">Search preview</CardTitle>
          <CardDescription>Roughly how a search result may look.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col gap-0.5 text-sm" aria-label="Search result preview">
            <span className="text-xs text-muted-foreground">/content/{slug || "your-post"}</span>
            <span className="text-base font-medium text-blue-700 dark:text-blue-400">{serpTitle}</span>
            <span className="text-muted-foreground">{serpDescription || "No description yet."}</span>
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle as="h2">Writing</CardTitle>
          <CardDescription>Calculated in your browser. Nothing is sent anywhere.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          <p>
            Readability: <strong>{readability.score}</strong> ({readability.label})
            {readability.sentences > 0 && <> · {readability.avgWordsPerSentence} words per sentence</>}
          </p>
          {keywords.length > 0 && (
            <p>
              Frequent words:{" "}
              {keywords.map((k, i) => (
                <span key={k.word}>
                  {i > 0 && ", "}
                  {k.word} ({k.count})
                </span>
              ))}
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
