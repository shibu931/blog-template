/** Client-safe exports of the posts module: schemas, workflow rules and DTO types. */
import type { PostDocument } from "@/editor/document";
import type {
  ContentWarning,
  PostSeo,
  PostSeries,
  PostStatus,
  PostVisibility,
  SourceType,
  WorkflowAction,
} from "./schemas";
import type { WorkflowSettings } from "./workflow";

export * from "./schemas";
export * from "./workflow";

export interface PostListItemDTO {
  id: string;
  title: string;
  slug: string;
  status: PostStatus;
  visibility: PostVisibility;
  author: string;
  /** "Parent › Child", or null when uncategorized. */
  category: string | null;
  tagCount: number;
  wordCount: number;
  /** Set when readers can open it now. */
  publicPath: string | null;
  scheduledAt: string | null;
  publishedAt: string | null;
  updatedAt: string;
  createdAt: string;
  deletedAt: string | null;
}

export interface EditorialNoteDTO {
  id: string;
  by: string;
  kind: "note" | "submit" | "approve" | "reject" | "flag" | "unflag";
  text: string;
  at: string;
}

export interface PostEditorDTO {
  id: string;
  version: number;
  status: PostStatus;
  /** `published` for a scheduled post whose time has passed but whose status is not yet settled. */
  effectiveStatus: PostStatus;
  title: string;
  subtitle: string;
  slug: string;
  excerpt: string;
  body: string;
  /** The rich document the editor loads. */
  doc: PostDocument;
  categoryId: string | null;
  tags: { id: string; name: string }[];
  visibility: PostVisibility;
  featuredMediaId: string | null;
  seo: PostSeo;
  source: { type: SourceType; url: string; attribution: string };
  series: PostSeries;
  contentWarnings: ContentWarning[];
  /** Drafted by the Story Importer: the import, and whether its rights allow publishing. */
  provenance: { importId: string; rightsStatus: string; publishable: boolean } | null;
  derived: {
    wordCount: number;
    charCount: number;
    readingTimeMin: number;
    toc: { id: string; level: 2 | 3 | 4; text: string }[];
    linkCount: number;
    externalLinkCount: number;
  };
  author: { id: string; displayName: string } | null;
  isOwner: boolean;
  live: {
    slug: string;
    publishedAt: string;
    updatedAt: string;
    isPublic: boolean;
    /** False when the working copy has unpublished changes. */
    matchesWorkingCopy: boolean;
  } | null;
  scheduledAt: string | null;
  revisionCount: number;
  deletedAt: string | null;
  notes: EditorialNoteDTO[];
  can: { edit: boolean; delete: boolean; restoreRevision: boolean; addNote: boolean; restoreFromTrash: boolean };
  actions: WorkflowAction[];
  settings: WorkflowSettings;
  createdAt: string;
  updatedAt: string;
}

export interface RevisionListItemDTO {
  id: string;
  number: number;
  reason: "create" | "save" | "restore";
  restoredFrom: number | null;
  title: string;
  wordCount: number;
  by: string;
  createdAt: string;
  isHead: boolean;
  isLive: boolean;
}

export interface RevisionComparisonDTO {
  from: { id: string; number: number; by: string; createdAt: string };
  to: { id: string; number: number; by: string; createdAt: string };
  fields: { label: string; from: string; to: string }[];
  body: { value: string; kind: "added" | "removed" | "same" }[];
}

export interface PublicPostDTO {
  id: string;
  slug: string;
  path: string;
  title: string;
  subtitle: string;
  excerpt: string;
  doc: PostDocument;
  readingTimeMin: number;
  wordCount: number;
  toc: { id: string; level: 2 | 3 | 4; text: string }[];
  seo: PostSeo;
  visibility: PostVisibility;
  author: { name: string; slug: string } | null;
  category: { name: string; path: string; breadcrumb: string[] } | null;
  tags: { name: string; slug: string }[];
  /** Cover image (library image), when the post has one. */
  featuredImage: { id: string; alt: string; width: number; height: number } | null;
  series: PostSeries;
  contentWarnings: ContentWarning[];
  publishedAt: string;
  updatedAt: string;
}

/** A post as listed (cards, search results): everything except the body. */
export type PublicPostSummaryDTO = Omit<PublicPostDTO, "doc" | "toc" | "wordCount"> & {
  /** The start of the body as plain text, for cards; empty for posts that are not public. */
  snippet: string;
};

export interface AutosaveDTO {
  baseVersion: number;
  title: string;
  subtitle: string;
  excerpt: string;
  doc: PostDocument;
  savedAt: string;
  /** The post was saved by someone else (or elsewhere) after this draft began. */
  stale: boolean;
}
