import "server-only";
import { Schema } from "mongoose";
import { defineModel } from "@/server/db/model";
import { CONTENT_WARNINGS, POST_STATUSES, POST_VISIBILITIES, SOURCE_TYPES } from "./schemas";

/**
 * Posts (DATABASE_SCHEMA.md §1.3). Working copy at the top level; `live` is the copy the
 * public site renders, set only by publish/schedule. Public visibility is decided at query
 * time (see public.ts): live exists, `live.publishedAt <= now`, not archived/flagged/deleted.
 */

const seoSchema = new Schema(
  {
    title: { type: String, default: "" },
    description: { type: String, default: "" },
    canonicalUrl: { type: String, default: "" },
    focusKeyword: { type: String, default: "" },
    noindex: { type: Boolean, default: false },
  },
  { _id: false },
);

const derivedSchema = new Schema(
  {
    wordCount: { type: Number, default: 0 },
    charCount: { type: Number, default: 0 },
    readingTimeMin: { type: Number, default: 0 },
    toc: { type: [new Schema({ id: String, level: Number, text: String }, { _id: false })], default: [] },
    linkCount: { type: Number, default: 0 },
    externalLinkCount: { type: Number, default: 0 },
    mediaIds: { type: [Schema.Types.ObjectId], default: [] },
  },
  { _id: false },
);

const seriesSchema = new Schema(
  { title: { type: String, default: "" }, part: { type: Number, default: null } },
  { _id: false },
);
const warningsField = { type: [{ type: String, enum: CONTENT_WARNINGS }], default: [] };

const liveSchema = new Schema(
  {
    revisionId: { type: Schema.Types.ObjectId, required: true },
    slug: { type: String, required: true },
    title: { type: String, required: true },
    subtitle: { type: String, default: "" },
    excerpt: { type: String, default: "" },
    content: { doc: { type: Schema.Types.Mixed, required: true }, schemaVersion: { type: Number, required: true } },
    derived: { type: derivedSchema, default: () => ({}) },
    seo: { type: seoSchema, default: () => ({}) },
    categoryId: { type: Schema.Types.ObjectId, default: null },
    tagIds: { type: [Schema.Types.ObjectId], default: [] },
    visibility: { type: String, enum: POST_VISIBILITIES, required: true },
    featuredMediaId: { type: Schema.Types.ObjectId, default: null },
    series: { type: seriesSchema, default: () => ({}) },
    contentWarnings: warningsField,
    publishedAt: { type: Date, required: true },
    updatedAt: { type: Date, required: true },
  },
  { _id: false },
);

const noteSchema = new Schema(
  {
    by: { type: Schema.Types.ObjectId, required: true },
    text: { type: String, required: true, maxlength: 1000 },
    kind: { type: String, enum: ["note", "submit", "approve", "reject", "flag", "unflag"], default: "note" },
    at: { type: Date, required: true },
  },
  { _id: true },
);

const postSchema = new Schema(
  {
    title: { type: String, required: true, maxlength: 160 },
    subtitle: { type: String, default: "", maxlength: 200 },
    slug: { type: String, required: true, maxlength: 80 },
    excerpt: { type: String, default: "", maxlength: 400 },
    content: {
      doc: { type: Schema.Types.Mixed, required: true },
      schemaVersion: { type: Number, required: true },
    },
    /** Plain text of the body (search, diff, analysis); excluded from list queries. */
    text: { type: String, default: "", select: false },
    derived: { type: derivedSchema, default: () => ({}) },
    authorId: { type: Schema.Types.ObjectId, required: true },
    categoryId: { type: Schema.Types.ObjectId, default: null },
    tagIds: { type: [Schema.Types.ObjectId], default: [] },
    visibility: { type: String, enum: POST_VISIBILITIES, default: "public" },
    featuredMediaId: { type: Schema.Types.ObjectId, default: null },
    seo: { type: seoSchema, default: () => ({}) },
    source: {
      type: { type: String, enum: SOURCE_TYPES, default: "original" },
      url: { type: String, default: "" },
      attribution: { type: String, default: "" },
    },
    series: { type: seriesSchema, default: () => ({}) },
    contentWarnings: warningsField,
    /**
     * Set by the Story Importer for a post drafted from an import: publishing is refused
     * unless the import's rights status allows it (see `assertPublishable`).
     */
    provenance: {
      type: new Schema(
        {
          importId: { type: Schema.Types.ObjectId, required: true },
          rightsStatus: { type: String, required: true },
          /** Decided by the importer from the rights status; posts only enforce it. */
          publishable: { type: Boolean, required: true, default: false },
        },
        { _id: false },
      ),
      default: null,
    },
    status: { type: String, enum: POST_STATUSES, required: true, default: "draft" },
    /** Status to return to when a moderation flag is lifted. */
    flaggedFrom: { type: String, enum: [...POST_STATUSES, null], default: null },
    scheduledAt: { type: Date, default: null },
    firstPublishedAt: { type: Date, default: null },
    live: { type: liveSchema, default: null },
    /** Plain text of the public copy, for public search only. */
    liveText: { type: String, default: "", select: false },
    headRevisionId: { type: Schema.Types.ObjectId, default: null },
    revisionCount: { type: Number, default: 0 },
    /** Optimistic concurrency for editor saves. */
    version: { type: Number, default: 0 },
    editorialNotes: { type: [noteSchema], default: [] },
    lastEditedBy: { type: Schema.Types.ObjectId, default: null },
    deletedAt: { type: Date, default: null },
    deletedBy: { type: Schema.Types.ObjectId, default: null },
  },
  { timestamps: true, collection: "posts", minimize: false },
);

postSchema.index({ slug: 1 }, { unique: true });
postSchema.index({ "live.slug": 1 }, { unique: true, partialFilterExpression: { "live.slug": { $type: "string" } } });
postSchema.index({ authorId: 1, deletedAt: 1, updatedAt: -1, _id: -1 });
postSchema.index({ deletedAt: 1, status: 1, updatedAt: -1, _id: -1 });
postSchema.index({ deletedAt: 1, updatedAt: -1, _id: -1 });
postSchema.index({ status: 1, "live.publishedAt": -1 });
postSchema.index({ "live.categoryId": 1, "live.publishedAt": -1 });
postSchema.index({ "live.tagIds": 1, "live.publishedAt": -1 });
postSchema.index(
  { "live.title": "text", "live.excerpt": "text", liveText: "text" },
  { weights: { "live.title": 10, "live.excerpt": 4, liveText: 1 }, name: "public_search", default_language: "none" },
);
postSchema.index({ categoryId: 1 });
postSchema.index({ "provenance.importId": 1 }, { sparse: true });
postSchema.index({ tagIds: 1 });
postSchema.index({ status: 1, scheduledAt: 1 }, { partialFilterExpression: { status: "scheduled" } });

export const Posts = defineModel("content", "Post", postSchema, "posts");

/**
 * Immutable snapshots of the working copy, one per content change (save, restore).
 * Workflow events (submit, approve, publish…) are in the audit log and editorial notes;
 * `posts.live.revisionId` marks which snapshot is public.
 */
const revisionSchema = new Schema(
  {
    postId: { type: Schema.Types.ObjectId, required: true },
    number: { type: Number, required: true },
    authorUserId: { type: Schema.Types.ObjectId, required: true },
    reason: { type: String, enum: ["create", "save", "restore"], required: true },
    restoredFrom: { type: Number, default: null },
    title: { type: String, required: true },
    subtitle: { type: String, default: "" },
    slug: { type: String, required: true },
    excerpt: { type: String, default: "" },
    content: { doc: { type: Schema.Types.Mixed, required: true }, schemaVersion: { type: Number, required: true } },
    text: { type: String, default: "" },
    wordCount: { type: Number, default: 0 },
    seo: { type: seoSchema, default: () => ({}) },
    meta: {
      categoryId: { type: Schema.Types.ObjectId, default: null },
      tagIds: { type: [Schema.Types.ObjectId], default: [] },
      visibility: { type: String, enum: POST_VISIBILITIES, default: "public" },
      series: { type: seriesSchema, default: () => ({}) },
      contentWarnings: warningsField,
    },
    contentHash: { type: String, required: true },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    collection: "postRevisions",
    versionKey: false,
    minimize: false,
  },
);

revisionSchema.index({ postId: 1, number: -1 }, { unique: true });

export const PostRevisions = defineModel("content", "PostRevision", revisionSchema, "postRevisions");

/**
 * Server-side autosave drafts (DATABASE_SCHEMA.md §1.4a): one per (post, user), overwritten
 * on every autosave and cleared by a successful save. NOT a revision and never public:
 * it only lets an editor recover unsaved work. Expires after 30 days.
 */
const autosaveSchema = new Schema(
  {
    postId: { type: Schema.Types.ObjectId, required: true },
    userId: { type: Schema.Types.ObjectId, required: true },
    baseVersion: { type: Number, required: true },
    title: { type: String, default: "" },
    subtitle: { type: String, default: "" },
    excerpt: { type: String, default: "" },
    doc: { type: Schema.Types.Mixed, required: true },
    savedAt: { type: Date, required: true },
  },
  { collection: "postAutosaves", versionKey: false, minimize: false },
);

autosaveSchema.index({ postId: 1, userId: 1 }, { unique: true });
autosaveSchema.index({ savedAt: 1 }, { expireAfterSeconds: 30 * 24 * 3600 });

export const PostAutosaves = defineModel("content", "PostAutosave", autosaveSchema, "postAutosaves");
