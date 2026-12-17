import { z } from "zod";

const objectId = z.string().regex(/^[a-f0-9]{24}$/, "Invalid id.");
export const MAX_COMMENT_CHARS = 2000;
export const MAX_COMMENT_DEPTH = 2;
/** Authors can edit their comment for this long after posting. */
export const EDIT_WINDOW_MS = 15 * 60_000;

const bodySchema = z
  .string()
  .max(MAX_COMMENT_CHARS, `At most ${MAX_COMMENT_CHARS} characters.`)
  .transform((v) =>
    v
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
      .replace(/\r\n?/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim(),
  )
  .refine((v) => v.length > 0, "Write something first.");

export const createCommentSchema = z.object({
  postId: objectId,
  parentId: objectId.nullable().default(null),
  body: bodySchema,
});
export const editCommentSchema = z.object({ id: objectId, body: bodySchema });
export const commentIdSchema = z.object({ id: objectId });
export const listCommentsSchema = z.object({ postId: objectId });
export const moderateCommentSchema = z.object({ id: objectId, status: z.enum(["published", "rejected", "spam"]) });
export const moderationQueueSchema = z.object({
  status: z.enum(["pending", "published", "rejected", "spam"]).default("pending"),
  before: z.string().max(64).optional(),
  limit: z.number().int().min(1).max(50).default(25),
});

export type CommentStatus = "pending" | "published" | "rejected" | "spam";

export interface PublicCommentDTO {
  id: string;
  parentId: string | null;
  depth: number;
  /** Empty when the comment is a placeholder for a removed one that still has replies. */
  body: string;
  removed: boolean;
  authorName: string;
  createdAt: string;
  edited: boolean;
  mine: boolean;
  /** Only set on the viewer's own comment while it is waiting for review. */
  pending: boolean;
  canEdit: boolean;
}

export interface OwnCommentDTO {
  id: string;
  body: string;
  status: CommentStatus;
  createdAt: string;
  post: { title: string; path: string } | null;
}

export interface ModerationCommentDTO {
  id: string;
  body: string;
  status: CommentStatus;
  holdReason: string;
  authorName: string;
  createdAt: string;
  post: { title: string; path: string } | null;
}
