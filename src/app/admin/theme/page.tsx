import { createHash } from "node:crypto";
import type { Metadata } from "next";
import { PageHeader } from "@/components/shared/page-header";
import { flattenTree, getCategoryTree } from "@/modules/categories";
import { listPublicPostOptions } from "@/modules/posts";
import { can } from "@/modules/rbac";
import { getThemeAdminState } from "@/modules/themes";
import { ThemeEditor } from "@/modules/themes/components/theme-editor";
import { requireAdminPage } from "../_lib/guard";

export const metadata: Metadata = { title: "Theme" };

export default async function ThemePage() {
  const { actor } = await requireAdminPage("theme.edit");
  const [state, tree, postOptions] = await Promise.all([
    getThemeAdminState(actor),
    getCategoryTree(),
    listPublicPostOptions(),
  ]);
  const posts = postOptions.map((p) => ({ id: p.id, label: p.title }));
  const categories = flattenTree(tree).map((c) => ({ id: c.id, label: c.breadcrumb.join(" › ") }));
  return (
    <>
      <PageHeader
        title="Theme"
        description="How the public site looks. Edits are saved as a draft; preview it, then publish."
      />
      {/* Remount when the stored draft changes (preset applied, rollback, save), so the form never
          keeps stale values that a later save would write back over the new draft. */}
      <ThemeEditor
        key={createHash("sha1").update(JSON.stringify(state.draft)).digest("hex")}
        state={state}
        categories={categories}
        posts={posts}
        canPublish={can(actor, "theme.publish")}
      />
    </>
  );
}
