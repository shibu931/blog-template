import "server-only";
import { listRoles } from "@/modules/rbac";

/** Role options for filters and pickers, highest rank first. */
export async function roleOptions(): Promise<{ key: string; name: string; rank: number }[]> {
  const roles = await listRoles();
  return roles.map((r) => ({ key: r.key, name: r.name, rank: r.rank }));
}
