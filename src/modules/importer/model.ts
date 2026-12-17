import "server-only";
import { Schema } from "mongoose";
import { defineModel } from "@/server/db/model";
import { EXTRACTION_METHODS, IMPORT_STATUSES, PAGE_KINDS, RIGHTS_STATUSES } from "./shared";

/**
 * Story Importer collections (Super Admin only). Stories themselves are ordinary posts; these
 * hold provenance, extraction results and rights. Large payloads (raw HTML, the immutable raw
 * extracted text and document) live in object storage under `importer/<id>/…`, not here.
 */

const sourceSchema = new Schema(
  {
    name: { type: String, required: true, maxlength: 80 },
    domain: { type: String, required: true, maxlength: 253 },
    allowLive: { type: Boolean, default: false },
    contentSelectors: { type: [String], default: [] },
    removeSelectors: { type: [String], default: [] },
    titleSelector: { type: String, default: "" },
    authorSelector: { type: String, default: "" },
    dateSelector: { type: String, default: "" },
    categorySelector: { type: String, default: "" },
    tagSelector: { type: String, default: "" },
    rightsHolder: { type: String, default: "" },
    permissionReference: { type: String, default: "" },
    permissionScope: { type: String, default: "" },
    notes: { type: String, default: "" },
    createdBy: { type: Schema.Types.ObjectId, required: true },
  },
  { timestamps: true, collection: "importSources" },
);
sourceSchema.index({ domain: 1 }, { unique: true });

export const ImportSources = defineModel("content", "ImportSource", sourceSchema, "importSources");

const detectedSchema = new Schema(
  {
    kind: { type: String, enum: ["wayback", "live"], required: true },
    fetchUrl: { type: String, required: true },
    originalUrl: { type: String, required: true },
    originalHost: { type: String, required: true },
    snapshotTimestamp: { type: String, default: null },
    snapshotUrl: { type: String, default: null },
    sourceId: { type: Schema.Types.ObjectId, default: null },
    sourceName: { type: String, default: null },
  },
  { _id: false },
);

const importSchema = new Schema(
  {
    submittedUrl: { type: String, required: true, maxlength: 2048 },
    /** Normalized original address (duplicate-URL checks). */
    normalizedUrl: { type: String, default: null },
    source: { type: detectedSchema, default: null },
    status: { type: String, enum: IMPORT_STATUSES, required: true },
    finalUrl: { type: String, default: null },
    chain: { type: [new Schema({ url: String, status: Number }, { _id: false })], default: [] },
    httpStatus: { type: Number, default: null },
    pageKind: { type: String, enum: [...PAGE_KINDS, null], default: null },
    method: { type: String, enum: [...EXTRACTION_METHODS, null], default: null },
    confidence: { type: Number, default: 0 },
    metadata: { type: Schema.Types.Mixed, default: null },
    stats: {
      words: { type: Number, default: 0 },
      paragraphs: { type: Number, default: 0 },
      readingTimeMin: { type: Number, default: 0 },
    },
    warnings: { type: [new Schema({ code: String, message: String }, { _id: false })], default: [] },
    duplicates: {
      type: [
        new Schema(
          {
            level: String,
            postId: { type: Schema.Types.ObjectId, default: null },
            importId: { type: Schema.Types.ObjectId, default: null },
            title: String,
            similarity: Number,
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    alternatives: { type: [new Schema({ url: String, timestamp: String }, { _id: false })], default: [] },
    options: { type: Schema.Types.Mixed, required: true },
    error: { type: String, default: null },
    errorCode: { type: String, default: null },
    /** SHA-256 of the fetched HTML (cache fingerprint) and of the raw extracted text. */
    htmlHash: { type: String, default: null },
    textHash: { type: String, default: null },
    fetchedAt: { type: Date, default: null },
    hasRaw: { type: Boolean, default: false },
    postId: { type: Schema.Types.ObjectId, default: null },
    /** Set while a draft is being created (a lock against double submits; stale after minutes). */
    draftingAt: { type: Date, default: null },
    rights: {
      status: { type: String, enum: RIGHTS_STATUSES, default: "unverified" },
      holder: { type: String, default: "" },
      reference: { type: String, default: "" },
      scope: { type: String, default: "" },
      notes: { type: String, default: "" },
      verifiedBy: { type: Schema.Types.ObjectId, default: null },
      verifiedAt: { type: Date, default: null },
    },
    attempts: { type: Number, default: 1 },
    importedBy: { type: Schema.Types.ObjectId, required: true },
  },
  { timestamps: true, collection: "importRecords", minimize: false },
);
importSchema.index({ createdAt: -1 });
importSchema.index({ normalizedUrl: 1, createdAt: -1 });
importSchema.index({ "source.snapshotUrl": 1, fetchedAt: -1 });
importSchema.index({ textHash: 1 });
importSchema.index({ postId: 1 }, { sparse: true });
importSchema.index({ status: 1, createdAt: -1 });

export const ImportRecords = defineModel("content", "ImportRecord", importSchema, "importRecords");
