import { z } from "zod";
import { slugSchema } from "@/lib/slug";

/** Client-safe post schemas and constants (forms and Server Actions share them). */

export const POST_STATUSES = [
  "draft",
  "pending_review",
  "approved",
  "scheduled",
  "published",
  "rejected",
  "archived",
  "flagged",
] as const;
export type PostStatus = (typeof POST_STATUSES)[number];

export const STATUS_LABELS: Record<PostStatus, string> = {
  draft: "Draft",
  pending_review: "Pending review",
  approved: "Approved",
  scheduled: "Scheduled",
  published: "Published",
  rejected: "Changes requested",
  archived: "Archived",
  flagged: "Flagged",
};

export const POST_VISIBILITIES = ["public", "unlisted", "members"] as const;
export type PostVisibility = (typeof POST_VISIBILITIES)[number];
export const VISIBILITY_LABELS: Record<PostVisibility, string> = {
  public: "Public",
  unlisted: "Unlisted (link only)",
  members: "Members only",
};

export const SOURCE_TYPES = ["original", "syndicated", "guest", "imported"] as const;
export type SourceType = (typeof SOURCE_TYPES)[number];

export const MAX_TAGS = 20;

/** Reader advisories shown above a post. A fixed list, so they read the same everywhere. */
export const CONTENT_WARNINGS = [
  "sexual_content",
  "strong_language",
  "violence",
  "non_consent",
  "abuse",
  "substance_use",
  "self_harm",
  "death",
] as const;
export type ContentWarning = (typeof CONTENT_WARNINGS)[number];
export const CONTENT_WARNING_LABELS: Record<ContentWarning, string> = {
  sexual_content: "Explicit sexual content",
  strong_language: "Strong language",
  violence: "Violence",
  non_consent: "Non-consent",
  abuse: "Abuse",
  substance_use: "Drug or alcohol use",
  self_harm: "Self-harm or suicide",
  death: "Death or grief",
};

/** Part of a multi-part story. Both empty = not part of a series. */
export const postSeriesSchema = z.object({
  title: z.string().trim().max(160, "At most 160 characters.").default(""),
  part: z
    .number()
    .int("Use a whole number.")
    .min(1, "Parts start at 1.")
    .max(999, "At most 999.")
    .nullable()
    .default(null),
});
export type PostSeries = z.infer<typeof postSeriesSchema>;
export const EMPTY_SERIES: PostSeries = { title: "", part: null };
export const MAX_BODY_CHARS = 200_000;

const objectId = z.string().regex(/^[a-f0-9]{24}$/, "Invalid id.");
const optionalUrl = z
  .string()
  .trim()
  .max(2048)
  .refine((v) => v === "" || /^https?:\/\//i.test(v), "Use a full http(s) URL.")
  .refine((v) => {
    if (v === "") return true;
    try {
      new URL(v);
      return true;
    } catch {
      return false;
    }
  }, "Enter a valid URL.");

export const postSeoSchema = z.object({
  title: z.string().trim().max(70, "At most 70 characters.").default(""),
  description: z.string().trim().max(160, "At most 160 characters.").default(""),
  canonicalUrl: optionalUrl.default(""),
  focusKeyword: z.string().trim().max(60).default(""),
  noindex: z.boolean().default(false),
});
export type PostSeo = z.infer<typeof postSeoSchema>;

export const postSourceSchema = z.object({
  type: z.enum(SOURCE_TYPES).default("original"),
  url: optionalUrl.default(""),
  attribution: z.string().trim().max(200).default(""),
});

/** The working-copy fields an editor can change. */
export const postFieldsSchema = z.object({
  title: z.string().trim().min(1, "Enter a title.").max(160, "At most 160 characters."),
  subtitle: z.string().trim().max(200).default(""),
  /** Empty = derive from the title (on create) or keep the current slug (on update). */
  slug: slugSchema.optional().or(z.literal("").transform(() => undefined)),
  excerpt: z.string().trim().max(400, "At most 400 characters.").default(""),
  /** Plain-text body (Phase 4 input; the rich editor replaces it in Phase 5). */
  body: z.string().max(MAX_BODY_CHARS, "The body is too long.").default(""),
  /**
   * The rich document (editor JSON). Validated and sanitized server-side by `prepareDocument`;
   * wins over `body` when present.
   */
  doc: z.unknown().optional(),
  categoryId: objectId.nullable().default(null),
  tagIds: z.array(objectId).max(MAX_TAGS, `At most ${MAX_TAGS} tags.`).default([]),
  visibility: z.enum(POST_VISIBILITIES).default("public"),
  /** Cover image from the media library (not part of revisions). */
  featuredMediaId: objectId.nullable().default(null),
  seo: postSeoSchema.default({ title: "", description: "", canonicalUrl: "", focusKeyword: "", noindex: false }),
  source: postSourceSchema.default({ type: "original", url: "", attribution: "" }),
  series: postSeriesSchema.default(EMPTY_SERIES),
  contentWarnings: z
    .array(z.enum(CONTENT_WARNINGS))
    .max(CONTENT_WARNINGS.length)
    .default([])
    .transform((v) => CONTENT_WARNINGS.filter((w) => v.includes(w))),
});
export type PostFieldsInput = z.input<typeof postFieldsSchema>;

export const createPostSchema = postFieldsSchema;
export const updatePostSchema = postFieldsSchema.extend({
  id: objectId,
  /** Optimistic concurrency: the version the editor started from. */
  baseVersion: z.number().int().min(0),
});

export const WORKFLOW_ACTIONS = [
  "submit",
  "withdraw",
  "approve",
  "reject",
  "publish",
  "schedule",
  "unschedule",
  "archive",
  "unarchive",
  "flag",
  "unflag",
] as const;
export type WorkflowAction = (typeof WORKFLOW_ACTIONS)[number];

export const transitionSchema = z.discriminatedUnion("action", [
  z.object({ id: objectId, action: z.literal("submit"), note: z.string().trim().max(1000).default("") }),
  z.object({ id: objectId, action: z.literal("withdraw") }),
  z.object({ id: objectId, action: z.literal("approve"), note: z.string().trim().max(1000).default("") }),
  z.object({
    id: objectId,
    action: z.literal("reject"),
    note: z.string().trim().min(3, "Tell the author what to change.").max(1000),
  }),
  z.object({ id: objectId, action: z.literal("publish") }),
  z.object({ id: objectId, action: z.literal("schedule"), scheduledAt: z.coerce.date() }),
  z.object({ id: objectId, action: z.literal("unschedule") }),
  z.object({ id: objectId, action: z.literal("archive") }),
  z.object({ id: objectId, action: z.literal("unarchive") }),
  z.object({ id: objectId, action: z.literal("flag"), note: z.string().trim().min(3, "Give a reason.").max(1000) }),
  z.object({ id: objectId, action: z.literal("unflag"), note: z.string().trim().max(1000).default("") }),
]);
export type TransitionInput = z.input<typeof transitionSchema>;

export const editorialNoteSchema = z.object({
  id: objectId,
  text: z.string().trim().min(1, "Write a note.").max(1000),
});

export const restoreRevisionSchema = z.object({
  id: objectId,
  revisionId: objectId,
  baseVersion: z.number().int().min(0),
});

/** Scheduling window. */
export const MIN_SCHEDULE_LEAD_MS = 60_000;
export const MAX_SCHEDULE_AHEAD_MS = 366 * 86_400_000;

export const POST_SORT_FIELDS = ["updatedAt", "createdAt", "title"] as const;
export type PostSortField = (typeof POST_SORT_FIELDS)[number];

/** Unsaved editor state sent by the autosave timer. Only content fields; never taxonomy or SEO. */
export const autosaveSchema = z.object({
  id: objectId,
  baseVersion: z.number().int().min(0),
  title: z.string().max(160).default(""),
  subtitle: z.string().max(200).default(""),
  excerpt: z.string().max(400).default(""),
  doc: z.unknown(),
});

export const postVersionSchema = z.object({ id: objectId });
