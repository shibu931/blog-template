import "server-only";
import { Schema } from "mongoose";
import { defineModel } from "@/server/db/model";

/** Raw events and sessions expire after this many days; daily aggregates are kept. */
export const RAW_RETENTION_DAYS = 180;
const RETENTION_SECONDS = RAW_RETENTION_DAYS * 86_400;

const utmSchema = new Schema(
  { source: String, medium: String, campaign: String, term: String, content: String },
  { _id: false },
);

const eventSchema = new Schema(
  {
    eventId: { type: String, required: true },
    ts: { type: Date, required: true },
    type: { type: String, required: true },
    sid: { type: String, default: "" },
    vid: { type: String, default: "" },
    path: { type: String, default: "" },
    postId: { type: Schema.Types.ObjectId },
    authorId: { type: Schema.Types.ObjectId },
    categoryId: { type: Schema.Types.ObjectId },
    channel: { type: String, default: "direct" },
    referrerHost: { type: String, default: "" },
    utm: { type: utmSchema },
    device: { type: String, default: "desktop" },
    browser: { type: String, default: "" },
    os: { type: String, default: "" },
    country: { type: String, default: "" },
    props: { type: Schema.Types.Mixed },
  },
  { collection: "analyticsEvents", versionKey: false },
);
eventSchema.index({ eventId: 1 }, { unique: true });
eventSchema.index({ ts: 1 }, { expireAfterSeconds: RETENTION_SECONDS });
eventSchema.index({ ts: -1, type: 1 });
eventSchema.index({ postId: 1, ts: -1 }, { sparse: true });

const sessionSchema = new Schema(
  {
    sid: { type: String, required: true },
    vid: { type: String, default: "" },
    startedAt: { type: Date, required: true },
    lastSeenAt: { type: Date, required: true },
    landingPath: { type: String, default: "" },
    exitPath: { type: String, default: "" },
    pageviews: { type: Number, default: 0 },
    engagedMs: { type: Number, default: 0 },
    channel: { type: String, default: "direct" },
    referrerHost: { type: String, default: "" },
    utm: { type: utmSchema },
    device: { type: String, default: "desktop" },
    country: { type: String, default: "" },
    conversions: { type: Number, default: 0 },
  },
  { collection: "analyticsSessions", versionKey: false },
);
sessionSchema.index({ sid: 1 }, { unique: true });
sessionSchema.index({ startedAt: -1 });
sessionSchema.index({ lastSeenAt: 1 }, { expireAfterSeconds: RETENTION_SECONDS });

const aggregateSchema = new Schema(
  {
    grain: { type: String, enum: ["day"], required: true },
    bucketStart: { type: Date, required: true },
    dim: { type: String, required: true },
    key: { type: String, default: "" },
    metrics: { type: Schema.Types.Mixed, required: true },
    computedAt: { type: Date, required: true },
  },
  { collection: "analyticsAggregates", versionKey: false },
);
aggregateSchema.index({ grain: 1, dim: 1, key: 1, bucketStart: 1 }, { unique: true });
aggregateSchema.index({ grain: 1, dim: 1, bucketStart: 1, "metrics.pageviews": -1 });

export const AnalyticsEvents = defineModel("analytics", "AnalyticsEvent", eventSchema, "analyticsEvents");
export const AnalyticsSessions = defineModel("analytics", "AnalyticsSession", sessionSchema, "analyticsSessions");
export const AnalyticsAggregates = defineModel(
  "analytics",
  "AnalyticsAggregate",
  aggregateSchema,
  "analyticsAggregates",
);
