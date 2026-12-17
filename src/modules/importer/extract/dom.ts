import { parseHTML } from "linkedom";

/**
 * HTML parsing for the importer. linkedom builds a DOM without a browser: no scripts run,
 * no resources load, no network access. Every function here is pure over the given markup.
 */
export type Doc = Document;

export function parseDocument(html: string): Doc {
  // linkedom needs a full document; fragments are wrapped.
  const source = /<html[\s>]/i.test(html) ? html : `<!doctype html><html><head></head><body>${html}</body></html>`;
  return parseHTML(source).document as unknown as Doc;
}

/** Text of a node with whitespace collapsed (non-breaking spaces count as spaces). */
export function textOf(node: Node | null | undefined): string {
  return (node?.textContent ?? "").replace(/[\s ]+/g, " ").trim();
}

export function countWordsIn(text: string): number {
  const m = text.match(/[\p{L}\p{N}]+(?:['’][\p{L}]+)*/gu);
  return m ? m.length : 0;
}

/** querySelectorAll that tolerates an invalid selector (profiles are user-entered). */
export function safeSelectAll(root: ParentNode, selector: string): Element[] {
  try {
    return [...root.querySelectorAll(selector)];
  } catch {
    return [];
  }
}

export function isValidSelector(selector: string): boolean {
  try {
    parseDocument("<p></p>").querySelectorAll(selector);
    return true;
  } catch {
    return false;
  }
}
