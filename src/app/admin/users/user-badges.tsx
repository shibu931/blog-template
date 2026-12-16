import { Badge } from "@/components/ui/badge";
import type { UserStatus } from "@/modules/users/shared";

export function StatusBadge({ status }: { status: UserStatus }) {
  return status === "active" ? <Badge variant="outline">Active</Badge> : <Badge variant="destructive">Suspended</Badge>;
}
