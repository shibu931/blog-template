import type { Metadata } from "next";
import { PageHeader } from "@/components/shared/page-header";
import { getCategoryTree, MAX_CATEGORY_DEPTH } from "@/modules/categories";
import { CategoryManager } from "@/modules/categories/components/category-manager";
import { requireAdminPage } from "../_lib/guard";

export const metadata: Metadata = { title: "Categories" };

export default async function CategoriesPage() {
  await requireAdminPage("category.manage");
  const tree = await getCategoryTree();
  return (
    <>
      <PageHeader
        title="Categories"
        description={`Organize posts in up to ${MAX_CATEGORY_DEPTH} levels. A post in a subcategory also appears in its parents.`}
      />
      <CategoryManager tree={tree} />
    </>
  );
}
