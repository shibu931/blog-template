import { z } from "zod";

/** URL slugs: lowercase ASCII letters, digits and single hyphens. Pure. */
export const SLUG_MAX = 80;
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function slugify(input: string, max = SLUG_MAX): string {
  const slug = input
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, max)
    .replace(/-+$/g, "");
  return slug;
}

export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, "Enter a slug.")
  .max(SLUG_MAX, `At most ${SLUG_MAX} characters.`)
  .regex(SLUG_PATTERN, "Use lowercase letters, numbers and single hyphens.");

/** `base`, `base-2`, `base-3`… — the first candidate `isTaken` rejects is skipped. */
export async function uniqueSlug(
  base: string,
  isTaken: (slug: string) => Promise<boolean>,
  max = SLUG_MAX,
): Promise<string> {
  const root = base || "untitled";
  if (!(await isTaken(root))) return root;
  for (let n = 2; n < 1000; n++) {
    const suffix = `-${n}`;
    const candidate = `${root.slice(0, max - suffix.length).replace(/-+$/g, "")}${suffix}`;
    if (!(await isTaken(candidate))) return candidate;
  }
  throw new Error("Could not find a free slug.");
}
