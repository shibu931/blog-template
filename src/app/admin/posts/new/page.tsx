import type { Metadata } from "next";
import { PageHeader } from "@/components/shared/page-header";
import { PostForm } from "@/modules/posts/components/post-form";
import { requireAdminPage } from "../../_lib/guard";
import { categoryOptions } from "../_lib";

export const metadata: Metadata = { title: "New post" };

export default async function NewPostPage() {
  await requireAdminPage("post.create");
  const categories = await categoryOptions();
  return (
    <>
      <PageHeader
        title="New post"
        description="Creates a draft. Nothing is public until it passes review and is published."
      />
      <PostForm categories={categories} />
    </>
  );
}
