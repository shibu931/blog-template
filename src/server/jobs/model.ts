import "server-only";
import { Schema } from "mongoose";
import { defineModel } from "@/server/db/model";

export const JOB_STATUSES = ["queued", "running", "done", "dead"] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

/** Statuses during which a dedupeKey is reserved. */
export const ACTIVE_JOB_STATUSES: JobStatus[] = ["queued", "running"];

const jobSchema = new Schema(
  {
    name: { type: String, required: true },
    payload: { type: Schema.Types.Mixed, default: {} },
    status: { type: String, enum: JOB_STATUSES, required: true, default: "queued" },
    runAt: { type: Date, required: true, default: () => new Date() },
    attempts: { type: Number, required: true, default: 0 },
    maxAttempts: { type: Number, required: true, default: 5 },
    lockedBy: { type: String, default: null },
    lockedUntil: { type: Date, default: null },
    lastError: { type: String, default: null },
    dedupeKey: { type: String, default: null },
    finishedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: "jobs", minimize: false },
);

// Claiming: oldest due queued job first.
jobSchema.index({ status: 1, runAt: 1 });
// Lease recovery: running jobs whose lease expired.
jobSchema.index({ status: 1, lockedUntil: 1 });
// At most one active job per dedupeKey.
jobSchema.index(
  { dedupeKey: 1 },
  {
    unique: true,
    partialFilterExpression: { dedupeKey: { $type: "string" }, status: { $in: ACTIVE_JOB_STATUSES } },
    name: "dedupeKey_active_unique",
  },
);
// Finished jobs are kept 7 days for inspection, then removed.
jobSchema.index({ finishedAt: 1 }, { expireAfterSeconds: 7 * 24 * 3600 });

export const Jobs = defineModel("content", "Job", jobSchema, "jobs");
