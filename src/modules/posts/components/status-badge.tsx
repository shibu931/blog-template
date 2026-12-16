import { Badge } from "@/components/ui/badge";
import { STATUS_LABELS, type PostStatus } from "../schemas";

const VARIANT: Record<PostStatus, "default" | "secondary" | "outline" | "destructive"> = {
  draft: "outline",
  pending_review: "secondary",
  approved: "secondary",
  scheduled: "secondary",
  published: "default",
  rejected: "destructive",
  archived: "outline",
  flagged: "destructive",
};

/** Post status as text (never colour alone). */
export function PostStatusBadge({ status }: { status: PostStatus }) {
  return <Badge variant={VARIANT[status]}>{STATUS_LABELS[status]}</Badge>;
}
