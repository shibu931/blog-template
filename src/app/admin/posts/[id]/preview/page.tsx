import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@/components/ui/button";
import { DocumentContent } from "@/editor/render";
import { getAuthorsByIds } from "@/modules/authors";
import { getCategoriesByIds } from "@/modules/categories";
import { getMediaByIds } from "@/modules/media";
import { getPostForEditor, STATUS_LABELS, type PostEditorDTO } from "@/modules/posts";
import type { Actor } from "@/modules/rbac";
import { getTagsByIds } from "@/modules/tags";
import { fontClass, themeCssVars } from "@/modules/themes/shared";
import { isAppError } from "@/server/errors";
import { ArticleFeaturedImage, ArticleHeader, ArticleTags, ArticleWarnings } from "@/site/components/article-parts";
import { getSiteTheme } from "@/site/components/site-frame";
import { requireAdminPage } from "../../../_lib/guard";

export const metadata: Metadata = { title: "Preview", robots: { index: false, follow: false } };

async function load(actor: Actor, id: string): Promise<PostEditorDTO> {
  try {
    return await getPostForEditor(actor, id);
  } catch (err) {
    if (isAppError(err) && err.code === "NOT_FOUND") notFound();
    throw err;
  }
}

/**
 * The working copy (not the live version) in the public article template and site theme,
 * for anyone who may read the post in the editor. Site header, footer, comments and
 * analytics are left out: this page is never public.
 */
export default async function PostPreviewPage({ params }: PageProps<"/admin/posts/[id]/preview">) {
  const { actor } = await requireAdminPage();
  const { id } = await params;
  const post = await load(actor, id);
  const [theme, categories, tags, media, authors] = await Promise.all([
    getSiteTheme(),
    getCategoriesByIds(post.categoryId ? [post.categoryId] : []),
    getTagsByIds(post.tags.map((t) => t.id)),
    getMediaByIds(post.featuredMediaId ? [post.featuredMediaId] : []),
    getAuthorsByIds(post.author ? [post.author.id] : []),
  ]);
  const category = post.categoryId ? categories.get(post.categoryId) : undefined;
  const image = post.featuredMediaId ? media.get(post.featuredMediaId) : undefined;
  const author = post.author ? authors.get(post.author.id) : undefined;
  const showToc = theme.article.showToc && post.derived.toc.length > 1;

  return (
    <div className="flex flex-col gap-4">
      <div
        role="status"
        className="flex flex-wrap items-center justify-between gap-3 rounded-md border bg-muted/40 px-4 py-3 text-sm"
      >
        <p>
          <span className="font-medium">Preview</span> of the working copy ({STATUS_LABELS[post.status]}
          {post.live && !post.live.matchesWorkingCopy ? ", with unpublished changes" : ""}). Readers can’t see this
          page.
        </p>
        <div className="flex gap-2">
          {post.live?.isPublic && (
            <Button asChild size="sm" variant="outline">
              <Link href={`/content/${post.live.slug}`}>View live</Link>
            </Button>
          )}
          <Button asChild size="sm">
            <Link href={`/admin/posts/${post.id}`}>Back to editor</Link>
          </Button>
        </div>
      </div>

      <div
        className={`site-frame rounded-md border bg-background px-4 py-12 text-foreground sm:px-6 ${fontClass(theme.tokens.bodyFont)} ${theme.tokens.mode === "dark" ? "dark" : ""}`}
        style={themeCssVars(theme) as React.CSSProperties}
        data-theme-preset={theme.preset}
        data-site-mode={theme.tokens.mode}
      >
        <div className={`mx-auto grid max-w-5xl gap-10 ${showToc ? "lg:grid-cols-[minmax(0,1fr)_14rem]" : ""}`}>
          <article
            className="mx-auto flex w-full min-w-0 flex-col gap-8"
            style={{ maxWidth: "var(--site-content-width)" }}
          >
            <ArticleHeader
              theme={theme}
              title={post.title}
              subtitle={post.subtitle}
              category={category ? { path: category.path, breadcrumb: category.breadcrumb } : null}
              author={post.author ? { name: post.author.displayName, slug: author?.slug ?? null } : null}
              publishedAt={post.live?.publishedAt ?? null}
              readingTimeMin={post.derived.readingTimeMin}
              series={post.series}
            />
            <ArticleWarnings warnings={post.contentWarnings} />
            <ArticleFeaturedImage
              image={image ? { id: image.id, alt: image.alt, width: image.width, height: image.height } : null}
            />
            <div className={`article-body ${fontClass(theme.tokens.bodyFont)}`}>
              <DocumentContent doc={post.doc} />
            </div>
            <ArticleTags tags={[...tags.values()].map((t) => ({ name: t.name, slug: t.slug }))} />
          </article>
          {showToc && (
            <aside className="hidden lg:block" aria-label="Table of contents">
              <nav className="sticky top-20 flex flex-col gap-2 text-sm">
                <p className="font-medium">On this page</p>
                <ul className="flex flex-col gap-1.5 border-l pl-3">
                  {post.derived.toc.map((h) => (
                    <li key={h.id} style={{ paddingLeft: `${(h.level - 2) * 0.75}rem` }}>
                      <a href={`#${h.id}`} className="text-muted-foreground hover:text-foreground hover:underline">
                        {h.text}
                      </a>
                    </li>
                  ))}
                </ul>
              </nav>
            </aside>
          )}
        </div>
      </div>
    </div>
  );
}
