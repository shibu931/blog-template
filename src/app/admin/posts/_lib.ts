import "server-only";
import { flattenTree, getCategoryTree } from "@/modules/categories";
import type { CategoryOption } from "@/modules/posts/components/post-form";

/** Category choices for selects: "Parent › Child", depth-first. */
export async function categoryOptions(): Promise<CategoryOption[]> {
  return flattenTree(await getCategoryTree()).map((c) => ({
    id: c.id,
    label: c.breadcrumb.join(" › "),
    depth: c.depth,
  }));
}
