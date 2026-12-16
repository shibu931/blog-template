import "server-only";
import { createHighlighter, type Highlighter } from "shiki";
import { CODE_LANGUAGES, type CodeLanguage } from "./document";

/**
 * Server-side syntax highlighting. Output is token data (text + CSS variables) that the
 * renderer turns into React spans, so no HTML string is ever injected. Only the languages
 * in CODE_LANGUAGES are loaded.
 */
const LIGHT = "github-light";
const DARK = "github-dark";

let highlighter: Promise<Highlighter> | undefined;
function getHighlighter(): Promise<Highlighter> {
  highlighter ??= createHighlighter({
    themes: [LIGHT, DARK],
    langs: CODE_LANGUAGES.filter((l) => l !== "text"),
  });
  return highlighter;
}

export interface HighlightedToken {
  text: string;
  light?: string;
  dark?: string;
  bold?: boolean;
  italic?: boolean;
}

/** Highlights `code`; plain text and any failure fall back to unstyled lines. */
export async function highlightCode(code: string, language: CodeLanguage): Promise<HighlightedToken[][]> {
  const plain = () => code.split("\n").map((line) => [{ text: line }]);
  if (language === "text") return plain();
  try {
    const h = await getHighlighter();
    const lines = h.codeToTokensWithThemes(code, { lang: language, themes: { light: LIGHT, dark: DARK } });
    return lines.map((line) =>
      line.map((tok) => ({
        text: tok.content,
        light: tok.variants.light?.color,
        dark: tok.variants.dark?.color,
        bold: ((tok.variants.light?.fontStyle ?? 0) & 2) !== 0 || undefined,
        italic: ((tok.variants.light?.fontStyle ?? 0) & 1) !== 0 || undefined,
      })),
    );
  } catch {
    return plain();
  }
}
