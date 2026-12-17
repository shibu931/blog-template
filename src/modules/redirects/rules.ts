/**
 * Redirect rules (Phase 11). Pure so the invariants (no loops, no chains, internal sources
 * only) are testable without a database.
 */
export const RESERVED_PREFIXES = ["/admin", "/api", "/account", "/_next", "/sign-in", "/sign-up", "/media", "/t.js"];

export type PlanResult = { ok: true; to: string; repoint: string[] } | { ok: false; reason: string };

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

export function isReserved(path: string): boolean {
  return path === "/" || RESERVED_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`));
}

/** A destination is an internal path or an absolute http(s) URL. */
export function normalizeTarget(target: string): string | null {
  const t = target.trim();
  if (t.startsWith("/") && !t.startsWith("//")) return normalizePath(t);
  try {
    const u = new URL(t);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

/**
 * Decides whether `from → to` may be added given the current table (`from → to` map, ignoring
 * the row being edited). Chains are collapsed: `to` is followed to its final destination, and
 * rows that pointed at `from` are repointed (returned in `repoint`). Loops are rejected.
 */
export function planRedirect(existing: ReadonlyMap<string, string>, fromRaw: string, toRaw: string): PlanResult {
  if (!fromRaw.trim().startsWith("/") || fromRaw.trim().startsWith("//")) {
    return { ok: false, reason: "The old address must be a path on this site, starting with /." };
  }
  const from = normalizePath(fromRaw);
  if (isReserved(from)) return { ok: false, reason: "That path belongs to the application and cannot be redirected." };
  let to = normalizeTarget(toRaw);
  if (to === null)
    return { ok: false, reason: "The destination must be a path starting with / or an http(s) address." };
  if (to === from) return { ok: false, reason: "A redirect cannot point at itself." };

  const seen = new Set<string>([from]);
  while (to.startsWith("/") && existing.has(to)) {
    if (seen.has(to)) return { ok: false, reason: "That would create a redirect loop." };
    seen.add(to);
    to = existing.get(to)!;
  }
  if (to === from || seen.has(to)) return { ok: false, reason: "That would create a redirect loop." };
  const repoint = [...existing].filter(([f, t]) => t === from && f !== from).map(([f]) => f);
  return { ok: true, to, repoint };
}
