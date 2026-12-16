import { z } from "zod";

/**
 * Helpers for URL-driven pages (tables, filters, date ranges). Pure and isomorphic.
 * URL state is untrusted input: every page parses it with a Zod schema, and anything
 * invalid falls back to a default instead of erroring.
 */

export type RawSearchParams = Record<string, string | string[] | undefined>;
export type ParamValues = Record<string, string | undefined>;

/** First value of each key; repeated keys are not used by these pages. */
export function flattenSearchParams(raw: RawSearchParams): ParamValues {
  const out: ParamValues = {};
  for (const [key, value] of Object.entries(raw)) {
    out[key] = Array.isArray(value) ? value[0] : value;
  }
  return out;
}

/**
 * Builds `pathname?query` from current params plus changes. A change of `undefined`
 * or "" removes the key. Keys are sorted so equal states produce equal URLs.
 */
export function hrefWith(pathname: string, current: ParamValues, changes: ParamValues = {}): string {
  const merged: ParamValues = { ...current, ...changes };
  const query = new URLSearchParams();
  for (const key of Object.keys(merged).sort()) {
    const value = merged[key];
    if (value !== undefined && value !== "") query.set(key, value);
  }
  const qs = query.toString();
  return qs ? `${pathname}?${qs}` : pathname;
}

/** Keys that select a page; any other change (filter, sort) must drop them. */
export const PAGE_KEYS = { after: undefined, before: undefined } as const;

/** Lenient field: invalid values become `undefined` rather than failing the whole parse. */
export function lenient<T extends z.ZodType>(schema: T) {
  return schema.optional().catch(undefined);
}

export const cursorParam = lenient(
  z
    .string()
    .max(1024)
    .regex(/^[A-Za-z0-9_-]+$/),
);
export const searchQueryParam = lenient(z.string().trim().max(100));

/** Sort/direction/page params for a table with the given sortable columns. */
export function tableParamsSchema<const F extends readonly [string, ...string[]]>(opts: {
  sortFields: F;
  defaultSort: F[number];
  defaultDir: "asc" | "desc";
}) {
  return z.object({
    sort: z.enum(opts.sortFields).catch(opts.defaultSort).default(opts.defaultSort),
    dir: z.enum(["asc", "desc"]).catch(opts.defaultDir).default(opts.defaultDir),
    after: cursorParam,
    before: cursorParam,
  });
}

/** Escapes user text for use inside a RegExp (search boxes use anchored prefix matches). */
export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
