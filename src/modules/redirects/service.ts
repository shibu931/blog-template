import "server-only";
import type { ClientSession } from "mongoose";
import { Redirects } from "./model";

/** Lowercase, single leading slash, no trailing slash (except "/"), no query/hash. */
export function normalizePath(path: string): string {
  const clean = path
    .split(/[?#]/)[0]!
    .trim()
    .toLowerCase()
    .replace(/\/{2,}/g, "/");
  const withSlash = clean.startsWith("/") ? clean : `/${clean}`;
  return withSlash.length > 1 ? withSlash.replace(/\/+$/, "") : withSlash;
}

/**
 * Records that content moved from `fromPath` to `toPath` (301), keeping the table free of
 * chains and loops:
 *  - real content now lives at `toPath`, so a redirect *from* it is removed;
 *  - redirects that pointed at `fromPath` now point straight at `toPath`;
 *  - any redirect that would point at itself is removed.
 */
export async function recordMove(fromPath: string, toPath: string, session?: ClientSession): Promise<void> {
  const from = normalizePath(fromPath);
  const to = normalizePath(toPath);
  if (from === to) return;
  await Redirects().deleteOne({ from: to }, { session });
  await Redirects().updateMany({ to: from }, { $set: { to } }, { session });
  await Redirects().deleteMany({ $expr: { $eq: ["$from", "$to"] } }, { session });
  await Redirects().updateOne(
    { from },
    { $set: { to, type: 301, source: "slug_change", enabled: true } },
    { upsert: true, session },
  );
}

/** Removes redirects pointing at `path` (the content there is gone for good). */
export async function removeRedirectsTo(path: string, session?: ClientSession): Promise<void> {
  await Redirects().deleteMany({ to: normalizePath(path) }, { session });
}

/** The redirect for `path`, if any (enabled only). Hit counting happens in Phase 11. */
export async function findRedirect(path: string): Promise<{ to: string; type: 301 | 302 } | null> {
  const doc = await Redirects()
    .findOne({ from: normalizePath(path), enabled: true }, { to: 1, type: 1 })
    .lean<{ to: string; type: 301 | 302 }>();
  return doc ? { to: doc.to, type: doc.type } : null;
}
