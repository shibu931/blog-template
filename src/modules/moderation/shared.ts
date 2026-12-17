import { z } from "zod";

export const SUBJECT_TYPES = ["post", "comment", "user"] as const;
export type SubjectType = (typeof SUBJECT_TYPES)[number];
export const RISK_BANDS = ["low", "medium", "high"] as const;
export const REPORT_SOURCES = ["user", "system"] as const;
export const REPORT_STATUSES = ["open", "in_review", "resolved", "dismissed", "escalated"] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];
export const REPORT_PRIORITIES = ["low", "normal", "high"] as const;
export const REPORT_REASONS = ["spam", "abuse", "duplicate", "misinformation", "copyright", "other", "auto"] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];
export const ACTION_KINDS = [
  "dismiss",
  "false_positive",
  "mark_spam",
  "escalate",
  "assign",
  "resolve",
  "approve",
  "reject",
  "flag",
] as const;
export type ActionKind = (typeof ACTION_KINDS)[number];

export const QUEUES = ["duplicates", "spam", "reports", "accounts"] as const;
export type QueueKey = (typeof QUEUES)[number];

const objectId = z.string().regex(/^[a-f\d]{24}$/i, "Invalid id");

export const createReportSchema = z.object({
  subjectType: z.enum(["post", "comment"]),
  subjectId: objectId,
  reason: z.enum(["spam", "abuse", "duplicate", "misinformation", "copyright", "other"]),
  details: z.string().trim().max(1000).default(""),
});

export const listQueueSchema = z.object({
  queue: z.enum(QUEUES),
  status: z.enum(["open", "closed"]).default("open"),
  cursor: z.string().optional(),
  limit: z.number().int().min(1).max(50).default(25),
});

export const resolveItemSchema = z.object({
  id: objectId,
  decision: z.enum(["dismiss", "false_positive", "resolve", "escalate"]),
  note: z.string().trim().max(1000).default(""),
});

export interface SignalDTO {
  code: string;
  group: string;
  severity: number;
  weight: number;
  explanation: string;
  evidence: string;
}

export interface SubjectDTO {
  type: SubjectType;
  id: string;
  title: string;
  excerpt: string;
  /** Where a moderator reviews it. */
  href: string | null;
  status: string;
  authorName: string | null;
}

export interface QueueItemDTO {
  id: string;
  queue: QueueKey;
  source: "user" | "system";
  reason: ReportReason;
  details: string;
  band: "low" | "medium" | "high" | null;
  score: number;
  priority: "low" | "normal" | "high";
  status: ReportStatus;
  createdAt: string;
  reporterName: string | null;
  subject: SubjectDTO | null;
  signals: SignalDTO[];
  /** Duplicate candidates (moderators only). */
  matches: { id: string; title: string; href: string; similarity: number; level: string }[];
  resolution: string;
}

export interface QueueCounts {
  duplicates: number;
  spam: number;
  reports: number;
  accounts: number;
}

export interface SuspiciousAccountDTO {
  userId: string;
  name: string;
  rejected: number;
  total: number;
  lastAt: string;
}
