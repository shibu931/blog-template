import { z } from "zod";
import { postSeriesSchema } from "@/modules/posts/shared";

/** Client-safe importer types and schemas (Story Importer, Super Admin only). */

export const RIGHTS_STATUSES = [
  "unverified",
  "permission_verified",
  "licensed",
  "public_domain_verified",
  "disputed",
  "rejected",
] as const;
export type RightsStatus = (typeof RIGHTS_STATUSES)[number];

export const RIGHTS_LABELS: Record<RightsStatus, string> = {
  unverified: "Unverified",
  permission_verified: "Permission verified",
  licensed: "Licensed",
  public_domain_verified: "Public domain verified",
  disputed: "Disputed",
  rejected: "Rejected",
};

/** Rights statuses that allow publishing an imported story. */
export const PUBLISHABLE_RIGHTS: readonly RightsStatus[] = [
  "permission_verified",
  "licensed",
  "public_domain_verified",
];

export const IMPORT_STATUSES = [
  /** Content extracted and ready for review. */
  "extracted",
  /** A draft post was created from it. */
  "drafted",
  /** The archive served a different snapshot or redirect; the Super Admin must choose. */
  "needs_choice",
  /** Retrieval or extraction failed (see error). */
  "failed",
] as const;
export type ImportStatus = (typeof IMPORT_STATUSES)[number];

export const EXTRACTION_MODES = ["auto", "profile", "readability", "generic"] as const;
export type ExtractionMode = (typeof EXTRACTION_MODES)[number];

export const EXTRACTION_METHODS = ["profile", "readability", "structured", "generic", "manual"] as const;
export type ExtractionMethod = (typeof EXTRACTION_METHODS)[number];

export const PAGE_KINDS = ["story", "empty", "redirect", "for_sale", "ad_only", "archive_error", "not_html"] as const;
export type PageKind = (typeof PAGE_KINDS)[number];

const httpUrl = z
  .string()
  .trim()
  .min(1, "Enter a web address.")
  .max(2048, "That address is too long.")
  .refine((v) => /^https?:\/\//i.test(v), "Use an http:// or https:// address.");

export const importOptionsSchema = z.object({
  mode: z.enum(EXTRACTION_MODES).default("auto"),
  /** Source profile to use; empty = automatic (by host). */
  sourceId: z
    .string()
    .regex(/^[a-f0-9]{24}$/)
    .nullable()
    .default(null),
  extractMetadata: z.boolean().default(true),
  detectDuplicates: z.boolean().default(true),
  detectMultipart: z.boolean().default(true),
  integrityChecks: z.boolean().default(true),
});
export type ImportOptions = z.infer<typeof importOptionsSchema>;

export const runImportSchema = z.object({
  url: httpUrl,
  options: importOptionsSchema.default(importOptionsSchema.parse({})),
  /** Re-download even if a recent copy of this exact snapshot is cached. */
  refresh: z.boolean().default(false),
});
export type RunImportInput = z.input<typeof runImportSchema>;

export const detectSourceSchema = z.object({ url: httpUrl });

const domainSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/, "Enter a domain such as example.com.");

const selectorList = z.array(z.string().trim().min(1).max(200)).max(20).default([]);

export const sourceSchema = z.object({
  name: z.string().trim().min(1, "Enter a name.").max(80),
  /** The original site's domain; covers subdomains. Archived copies of it use the same profile. */
  domain: domainSchema,
  /** Allow fetching the live site directly (only when the owner authorized it). */
  allowLive: z.boolean().default(false),
  contentSelectors: selectorList,
  removeSelectors: selectorList,
  titleSelector: z.string().trim().max(200).default(""),
  authorSelector: z.string().trim().max(200).default(""),
  dateSelector: z.string().trim().max(200).default(""),
  categorySelector: z.string().trim().max(200).default(""),
  tagSelector: z.string().trim().max(200).default(""),
  rightsHolder: z.string().trim().max(200).default(""),
  permissionReference: z.string().trim().max(500).default(""),
  permissionScope: z.string().trim().max(500).default(""),
  notes: z.string().trim().max(2000).default(""),
});
export type SourceInput = z.input<typeof sourceSchema>;
export type SourceValues = z.output<typeof sourceSchema>;

export interface SourceDTO extends SourceValues {
  id: string;
  createdAt: string;
  updatedAt: string;
}

export interface DetectedSource {
  kind: "wayback" | "live";
  /** The URL that will be fetched. */
  fetchUrl: string;
  /** The page's address on the original site. */
  originalUrl: string;
  originalHost: string;
  /** Wayback only. */
  snapshotTimestamp: string | null;
  snapshotUrl: string | null;
  /** Matching source profile, when there is one. */
  sourceId: string | null;
  sourceName: string | null;
}

export interface ExtractedMetadata {
  title: string | null;
  subtitle: string | null;
  author: string | null;
  category: string | null;
  subcategory: string | null;
  tags: string[];
  publishedAt: string | null;
  description: string | null;
  seriesTitle: string | null;
  partNumber: number | null;
  previousUrl: string | null;
  nextUrl: string | null;
  relatedUrls: string[];
}

export interface IntegrityWarning {
  code: string;
  message: string;
}

export interface DuplicateFinding {
  level: "url" | "exact" | "normalized" | "near" | "title" | "paragraph";
  postId: string | null;
  importId: string | null;
  title: string;
  similarity: number;
}

export interface ImportDTO {
  id: string;
  status: ImportStatus;
  submittedUrl: string;
  source: DetectedSource | null;
  finalUrl: string | null;
  httpStatus: number | null;
  pageKind: PageKind | null;
  method: ExtractionMethod | null;
  confidence: number;
  metadata: ExtractedMetadata | null;
  stats: { words: number; paragraphs: number; readingTimeMin: number };
  warnings: IntegrityWarning[];
  duplicates: DuplicateFinding[];
  /** Other snapshots the Super Admin may pick instead (never chosen automatically). */
  alternatives: { url: string; timestamp: string }[];
  options: ImportOptions;
  error: string | null;
  postId: string | null;
  rights: {
    status: RightsStatus;
    holder: string;
    reference: string;
    scope: string;
    notes: string;
    verifiedBy: string | null;
    verifiedAt: string | null;
  };
  fromCache: boolean;
  attempts: number;
  importedBy: string;
  createdAt: string;
  updatedAt: string;
}

/** Wayback address for another part of a story, at the same capture time (the archive may offer a nearby one instead). */
export function waybackAddress(originalUrl: string, timestamp: string): string {
  return `https://web.archive.org/web/${timestamp}/${originalUrl}`;
}

export const STATUS_LABELS: Record<ImportStatus, string> = {
  extracted: "Ready for review",
  drafted: "Draft created",
  needs_choice: "Needs your choice",
  failed: "Failed",
};

export const METHOD_LABELS: Record<ExtractionMethod, string> = {
  profile: "Source profile selectors",
  readability: "Readability",
  structured: "Structured data",
  generic: "Generic text detection",
  manual: "Pasted manually",
};

export const MODE_LABELS: Record<ExtractionMode, string> = {
  auto: "Automatic (recommended)",
  profile: "Source profile selectors only",
  readability: "Readability only",
  generic: "Generic text detection only",
};

export const DUPLICATE_LABELS: Record<DuplicateFinding["level"], string> = {
  url: "Same address imported before",
  exact: "Identical text",
  normalized: "Same text (formatting differs)",
  near: "Nearly the same text",
  title: "Very similar title",
  paragraph: "Shares long paragraphs",
};

// ---------- drafts ----------

export const MAX_DRAFT_TAGS = 20;

export const createDraftSchema = z.object({
  id: z.string().regex(/^[a-f0-9]{24}$/, "Invalid id."),
  title: z.string().trim().min(1, "Enter a title.").max(160, "At most 160 characters."),
  categoryId: z
    .string()
    .regex(/^[a-f0-9]{24}$/, "Invalid id.")
    .nullable()
    .default(null),
  /** Tag names: existing tags are reused (case ignored), missing ones created. */
  tags: z
    .array(z.string().trim().min(1).max(50, "Tag names are at most 50 characters."))
    .max(MAX_DRAFT_TAGS, `At most ${MAX_DRAFT_TAGS} tags.`)
    .default([]),
  attribution: z.string().trim().max(200, "At most 200 characters.").default(""),
  series: postSeriesSchema.default({ title: "", part: null }),
});
export type CreateDraftInput = z.input<typeof createDraftSchema>;

export interface CreateDraftResult {
  postId: string;
  createdTags: string[];
  skippedTags: string[];
}

/** "Originally published by X on site.com, 4 March 2009." (at most 200 characters). */
export function defaultAttribution(item: Pick<ImportDTO, "metadata" | "source">): string {
  const author = item.metadata?.author?.trim();
  const host = item.source?.originalHost;
  const date = item.metadata?.publishedAt ? new Date(item.metadata.publishedAt) : null;
  const when =
    date && !Number.isNaN(date.getTime())
      ? date.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })
      : null;
  let text = "Originally published";
  if (author) text += ` by ${author}`;
  if (host) text += ` on ${host}`;
  if (when) text += `, ${when}`;
  return text === "Originally published" ? "" : `${text}.`.slice(0, 200);
}

/** The description as an excerpt: at most 400 characters, cut at a word boundary. */
export function excerptFrom(description: string | null | undefined): string {
  const text = (description ?? "").replace(/\s+/g, " ").trim();
  if (text.length <= 400) return text;
  const cut = text.slice(0, 399);
  const space = cut.lastIndexOf(" ");
  return `${(space > 200 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

const nameKey = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/**
 * The site category that best matches the source's category and subcategory, by name, or
 * null. A category named like the subcategory, under one named like the category, wins.
 */
export function suggestCategory<T extends { id: string; breadcrumb: string[] }>(
  metadata: Pick<ExtractedMetadata, "category" | "subcategory"> | null,
  categories: T[],
): T | null {
  if (!metadata) return null;
  const cat = metadata.category ? nameKey(metadata.category) : "";
  const sub = metadata.subcategory ? nameKey(metadata.subcategory) : "";
  if (!cat && !sub) return null;
  const leaf = (c: T) => nameKey(c.breadcrumb.at(-1) ?? "");
  const has = (c: T, k: string) => c.breadcrumb.some((b) => nameKey(b) === k);
  return (
    (sub && cat ? categories.find((c) => leaf(c) === sub && has(c, cat)) : undefined) ??
    (sub ? categories.find((c) => leaf(c) === sub) : undefined) ??
    (cat ? categories.find((c) => leaf(c) === cat) : undefined) ??
    null
  );
}

// ---------- rights ----------

/** What each status needs on record before it can be set. */
export const RIGHTS_REQUIREMENTS: Partial<Record<RightsStatus, { holder: boolean; reference: boolean }>> = {
  permission_verified: { holder: true, reference: true },
  licensed: { holder: true, reference: true },
  public_domain_verified: { holder: false, reference: true },
};

export const RIGHTS_HELP: Record<RightsStatus, string> = {
  unverified: "No permission on record yet. Drafts are allowed; publishing is not.",
  permission_verified: "The rights holder gave written permission. Record who and where it is kept.",
  licensed: "Covered by a licence (for example Creative Commons). Record the licence and where it is stated.",
  public_domain_verified: "Checked to be in the public domain. Record how this was verified.",
  disputed: "Someone contests the rights. Publishing is blocked until resolved.",
  rejected: "Permission was refused or withdrawn. Publishing is blocked.",
};

export const setRightsSchema = z
  .object({
    id: z.string().regex(/^[a-f0-9]{24}$/, "Invalid id."),
    status: z.enum(RIGHTS_STATUSES),
    holder: z.string().trim().max(200, "At most 200 characters.").default(""),
    reference: z.string().trim().max(500, "At most 500 characters.").default(""),
    scope: z.string().trim().max(500, "At most 500 characters.").default(""),
    notes: z.string().trim().max(2000, "At most 2000 characters.").default(""),
  })
  .superRefine((v, ctx) => {
    const need = RIGHTS_REQUIREMENTS[v.status];
    if (need?.holder && !v.holder)
      ctx.addIssue({ code: "custom", path: ["holder"], message: "Name the rights holder for this status." });
    if (need?.reference && !v.reference)
      ctx.addIssue({
        code: "custom",
        path: ["reference"],
        message: "Say where the permission, licence or verification is recorded.",
      });
  });
export type SetRightsInput = z.input<typeof setRightsSchema>;

export interface SetRightsResult {
  item: ImportDTO;
  /** The draft was scheduled and was taken off the schedule (publishing is no longer allowed). */
  unscheduled: boolean;
  /** The draft is already public although publishing is no longer allowed. */
  livePublic: boolean;
}

export const isPublishableRights = (status: RightsStatus) => PUBLISHABLE_RIGHTS.includes(status);
