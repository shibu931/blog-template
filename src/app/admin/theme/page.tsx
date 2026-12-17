import type { Metadata } from "next";
import { PageHeader } from "@/components/shared/page-header";
import { flattenTree, getCategoryTree } from "@/modules/categories";
import { can } from "@/modules/rbac";
import { getThemeAdminState } from "@/modules/themes";
import { ThemeEditor } from "@/modules/themes/components/theme-editor";
import { requireAdminPage } from "../_lib/guard";

export const metadata: Metadata = { title: "Theme" };

export default async function ThemePage() {
  const { actor } = await requireAdminPage("theme.edit");
  const [state, tree] = await Promise.all([getThemeAdminState(actor), getCategoryTree()]);
  const categories = flattenTree(tree).map((c) => ({ id: c.id, label: c.breadcrumb.join(" › ") }));
  return (
    <>
      <PageHeader
        title="Theme"
        description="How the public site looks. Edits are saved as a draft; preview it, then publish."
      />
      <ThemeEditor state={state} categories={categories} canPublish={can(actor, "theme.publish")} />
    </>
  );
}
