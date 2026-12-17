import "server-only";
import { Schema } from "mongoose";
import { defineModel } from "@/server/db/model";
import {
  ACTION_KINDS,
  REPORT_PRIORITIES,
  REPORT_REASONS,
  REPORT_SOURCES,
  REPORT_STATUSES,
  RISK_BANDS,
  SUBJECT_TYPES,
} from "./shared";

/** Collections of DATABASE_SCHEMA.md §1.6. */

const signalSchema = new Schema(
  {
    code: { type: String, required: true },
    group: { type: String, required: true },
    severity: { type: Number, required: true },
    weight: { type: Number, required: true },
    explanation: { type: String, required: true, maxlength: 400 },
    evidence: { type: String, default: "", maxlength: 400 },
  },
  { _id: false },
);

const detectionSchema = new Schema(
  {
    subjectType: { type: String, enum: SUBJECT_TYPES, required: true },
    subjectId: { type: Schema.Types.ObjectId, required: true },
    /** Post version or comment updatedAt millis, so a re-analysis after an edit is a new record. */
    subjectVersion: { type: Number, default: 0 },
    analyzerVersion: { type: Number, required: true },
    score: { type: Number, required: true, min: 0, max: 100 },
    band: { type: String, enum: RISK_BANDS, required: true },
    signals: { type: [signalSchema], default: [] },
    /** Duplicate candidates (post ids), moderators only. */
    matches: {
      type: [new Schema({ subjectId: Schema.Types.ObjectId, level: String, similarity: Number }, { _id: false })],
      default: [],
    },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: "spamDetections", versionKey: false },
);
detectionSchema.index({ subjectType: 1, subjectId: 1, createdAt: -1 });
detectionSchema.index({ band: 1, createdAt: -1 });

export const SpamDetections = defineModel("content", "SpamDetection", detectionSchema, "spamDetections");

const fingerprintSchema = new Schema(
  {
    postId: { type: Schema.Types.ObjectId, required: true },
    exactHash: { type: String, required: true },
    normHash: { type: String, required: true },
    titleNormHash: { type: String, required: true },
    minhashBands: { type: [String], default: [] },
    shingleCount: { type: Number, default: 0 },
  },
  { timestamps: { createdAt: false, updatedAt: true }, collection: "contentFingerprints", versionKey: false },
);
fingerprintSchema.index({ postId: 1 }, { unique: true });
fingerprintSchema.index({ exactHash: 1 });
fingerprintSchema.index({ normHash: 1 });
fingerprintSchema.index({ titleNormHash: 1 });
fingerprintSchema.index({ minhashBands: 1 });

export const ContentFingerprints = defineModel(
  "content",
  "ContentFingerprint",
  fingerprintSchema,
  "contentFingerprints",
);

const paragraphSchema = new Schema(
  {
    postId: { type: Schema.Types.ObjectId, required: true },
    hash: { type: String, required: true },
    idx: { type: Number, required: true },
  },
  { collection: "contentParagraphs", versionKey: false },
);
paragraphSchema.index({ hash: 1, postId: 1 });
paragraphSchema.index({ postId: 1 });

export const ContentParagraphs = defineModel("content", "ContentParagraph", paragraphSchema, "contentParagraphs");

const reportSchema = new Schema(
  {
    subjectType: { type: String, enum: SUBJECT_TYPES, required: true },
    subjectId: { type: Schema.Types.ObjectId, required: true },
    source: { type: String, enum: REPORT_SOURCES, required: true },
    reporterUserId: { type: Schema.Types.ObjectId, default: null },
    reason: { type: String, enum: REPORT_REASONS, required: true },
    details: { type: String, default: "", maxlength: 1000 },
    detectionId: { type: Schema.Types.ObjectId, default: null },
    /** Highest band seen (system reports). */
    band: { type: String, enum: [...RISK_BANDS, null], default: null },
    score: { type: Number, default: 0 },
    /** Queue the item belongs to (`duplicates`, `spam`, `reports`, `accounts`). */
    queue: { type: String, required: true },
    status: { type: String, enum: REPORT_STATUSES, required: true, default: "open" },
    priority: { type: String, enum: REPORT_PRIORITIES, default: "normal" },
    assigneeUserId: { type: Schema.Types.ObjectId, default: null },
    resolution: { type: String, default: "" },
    resolvedBy: { type: Schema.Types.ObjectId, default: null },
    resolvedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: "moderationReports", versionKey: false },
);
const OPEN = { status: { $in: ["open", "in_review", "escalated"] } };
reportSchema.index({ status: 1, queue: 1, priority: 1, createdAt: -1 });
reportSchema.index({ subjectType: 1, subjectId: 1, status: 1 });
// One open report per user per subject (re-reporting is a no-op) …
reportSchema.index(
  { reporterUserId: 1, subjectType: 1, subjectId: 1 },
  { unique: true, partialFilterExpression: { source: "user", ...OPEN } },
);
// … and one open system item per subject and queue (re-analysis updates it).
reportSchema.index(
  { subjectType: 1, subjectId: 1, queue: 1 },
  { unique: true, partialFilterExpression: { source: "system", ...OPEN } },
);

export const ModerationReports = defineModel("content", "ModerationReport", reportSchema, "moderationReports");

/** Immutable record of every decision (never updated or deleted). */
const actionSchema = new Schema(
  {
    subjectType: { type: String, enum: SUBJECT_TYPES, required: true },
    subjectId: { type: Schema.Types.ObjectId, required: true },
    actorUserId: { type: Schema.Types.ObjectId, required: true },
    action: { type: String, enum: ACTION_KINDS, required: true },
    note: { type: String, default: "", maxlength: 1000 },
    reportId: { type: Schema.Types.ObjectId, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: "moderationActions", versionKey: false },
);
actionSchema.index({ subjectType: 1, subjectId: 1, createdAt: -1 });
actionSchema.index({ actorUserId: 1, createdAt: -1 });

export const ModerationActions = defineModel("content", "ModerationAction", actionSchema, "moderationActions");
