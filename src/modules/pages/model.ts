import "server-only";
import { Schema } from "mongoose";
import { defineModel } from "@/server/db/model";

/**
 * Pages: a working copy (`draft`) and the published copy (`live`, null until published).
 * `slug` is the working address; `liveSlug` the address readers use, which changes only on
 * publish (the old one then redirects). Each publish also stores a revision.
 */
const contentSchema = new Schema(
  {
    title: { type: String, required: true, maxlength: 120 },
    body: { type: Schema.Types.Mixed, required: true },
    layout: { type: String, enum: ["standard", "wide", "no-title"], default: "standard" },
    contactForm: { type: Boolean, default: false },
    seoTitle: { type: String, default: "", maxlength: 70 },
    seoDescription: { type: String, default: "", maxlength: 170 },
    noindex: { type: Boolean, default: false },
  },
  { _id: false },
);

const pageSchema = new Schema(
  {
    slug: { type: String, required: true, maxlength: 80 },
    liveSlug: { type: String, default: null, maxlength: 80 },
    draft: { type: contentSchema, required: true },
    live: { type: contentSchema, default: null },
    version: { type: Number, default: 0 },
    revisionCount: { type: Number, default: 0 },
    publishedAt: { type: Date, default: null },
    liveUpdatedAt: { type: Date, default: null },
    /** Starter pages that must be checked by a person before publishing (the privacy policy). */
    needsReview: { type: Boolean, default: false },
    starter: { type: String, enum: ["about", "contact", "privacy", null], default: null },
    createdBy: { type: Schema.Types.ObjectId, default: null },
    updatedBy: { type: Schema.Types.ObjectId, default: null },
  },
  { timestamps: true, collection: "pages" },
);
pageSchema.index({ slug: 1 }, { unique: true });
pageSchema.index({ liveSlug: 1 }, { unique: true, partialFilterExpression: { liveSlug: { $type: "string" } } });

const revisionSchema = new Schema(
  {
    pageId: { type: Schema.Types.ObjectId, required: true },
    revision: { type: Number, required: true },
    slug: { type: String, required: true },
    content: { type: contentSchema, required: true },
    publishedAt: { type: Date, required: true },
    publishedBy: { type: Schema.Types.ObjectId, default: null },
  },
  { collection: "pageRevisions", versionKey: false },
);
revisionSchema.index({ pageId: 1, revision: -1 }, { unique: true });

export const Pages = defineModel("content", "Page", pageSchema, "pages");
export const PageRevisions = defineModel("content", "PageRevision", revisionSchema, "pageRevisions");
