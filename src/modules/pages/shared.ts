/** Client-safe exports of the pages module. */
import type { PostDocument } from "@/editor/document";
import type { PageLayout, StarterPage } from "./schemas";

export * from "./schemas";

export interface PageContent {
  title: string;
  body: PostDocument;
  layout: PageLayout;
  contactForm: boolean;
  seoTitle: string;
  seoDescription: string;
  noindex: boolean;
}

/** draft: never published; published: live matches the draft; changed: live, with unpublished edits. */
export type PageStatus = "draft" | "published" | "changed";

export interface PageListItem {
  id: string;
  title: string;
  slug: string;
  liveSlug: string | null;
  status: PageStatus;
  updatedAt: string;
  needsReview: boolean;
}

export interface PageRevisionDTO {
  revision: number;
  title: string;
  slug: string;
  publishedAt: string;
}

export interface PageAdminDTO {
  id: string;
  version: number;
  slug: string;
  liveSlug: string | null;
  status: PageStatus;
  draft: PageContent;
  publishedAt: string | null;
  updatedAt: string;
  needsReview: boolean;
  starter: StarterPage | null;
  revisions: PageRevisionDTO[];
}

export interface PublicPageDTO extends PageContent {
  slug: string;
  publishedAt: string;
  updatedAt: string;
}
