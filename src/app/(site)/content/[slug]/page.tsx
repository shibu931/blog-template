import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect, redirect } from "next/navigation";
import { connection } from "next/server";
import { cache, Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { DocumentContent } from "@/editor/render";
import { env } from "@/env";
import { formatDate } from "@/lib/format";
import { mediaSrcSet, mediaUrl } from "@/lib/media-url";
import { Engagement } from "@/site/components/engagement";
import { articleJsonLd, breadcrumbJsonLd } from "@/lib/jsonld";
import { absoluteUrl, articleMetadata, notFoundMetadata } from "@/lib/seo";
import { JsonLd } from "@/site/components/json-ld";
import { getSettings } from "@/modules/settings";
import { getAuth } from "@/modules/auth";
import { fontClass } from "@/modules/themes/shared";
import { currentMinute, loadArticle } from "@/site/data";
import { FollowControl } from "@/site/components/follow-control";
import { PostList } from "@/site/components/post-card";
import { ReadingProgress } from "@/site/components/reading-progress";
import { getSiteTheme } from "@/site/components/site-frame";
import { ShareLinks } from "@/site/components/share-links";

/**
 * Public article page. Data comes from the cached public reads (tags: posts, taxonomy,
 * authors); only the live copy is ever read, never drafts (posts/public.ts). Status codes
 * for missing posts and redirects are streamed (200) under Cache Components; see
 * SECURITY.md "Known limitations".
 */

const lookup = cache(async (slug: string) => {
  await connection();
  return loadArticle(slug, currentMinute());
});

export async function generateMetadata({ params }: PageProps<"/content/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const data = await lookup(slug);
  if (data.lookup.kind !== "post") return notFoundMetadata;
  const theme = await getSiteTheme();
  return articleMetadata(data.lookup.post, theme.site, env().APP_URL);
}

export default function ContentPage({ params }: PageProps<"/content/[slug]">) {
  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-12 sm:px-6">
      <Suspense fallback={<ArticleSkeleton />}>
        <Article params={params} />
      </Suspense>
    </main>
  );
}

async function Article({ params }: Pick<PageProps<"/content/[slug]">, "params">) {
  const { slug } = await params;
  const data = await lookup(slug);
  const result = data.lookup;
  if (result.kind === "redirect") {
    if (result.permanent) permanentRedirect(result.to);
    redirect(result.to);
  }
  if (result.kind === "missing") notFound();
  const { post } = result;
  const theme = await getSiteTheme();
  const membersOnly = post.visibility === "members";
  const canRead = membersOnly ? !!(await getAuth()) : true;
  const url = absoluteUrl(env().APP_URL, post.path);
  const showToc = theme.article.showToc && canRead && post.toc.length > 1;
  const seo = await getSettings("seo");
  const org = { name: theme.site.name, description: theme.site.description, sameAs: seo.sameAs };
  const segments = post.category ? post.category.path.split("/") : [];
  const crumbs = [
    { name: "Home", path: "/" },
    ...segments.map((_, i) => ({
      name: post.category!.breadcrumb[i] ?? segments[i]!,
      path: `/category/${segments.slice(0, i + 1).join("/")}`,
    })),
    { name: post.title, path: post.path },
  ];
  const structured = [
    articleJsonLd(
      {
        path: post.path,
        title: post.title,
        description: post.seo.description || post.excerpt || post.subtitle,
        author: post.author,
        tags: post.tags,
        featuredImage: post.featuredImage,
        wordCount: post.wordCount,
        publishedAt: post.publishedAt,
        updatedAt: post.updatedAt,
        membersOnly,
      },
      org,
      env().APP_URL,
    ),
    breadcrumbJsonLd(crumbs, env().APP_URL),
  ];

  return (
    <>
      <JsonLd data={structured} />
      {theme.article.showProgress && canRead && <ReadingProgress />}
      <div className={`mx-auto grid gap-10 ${showToc ? "lg:grid-cols-[minmax(0,1fr)_14rem]" : ""}`}>
        <article
          data-reading-min={post.readingTimeMin}
          className="mx-auto flex w-full min-w-0 flex-col gap-8"
          style={{ maxWidth: "var(--site-content-width)" }}
        >
          <header className="flex flex-col gap-3">
            {post.category && (
              <nav aria-label="Breadcrumb" className="text-sm text-muted-foreground">
                <Link href={`/category/${post.category.path}`} className="hover:underline">
                  {post.category.breadcrumb.join(" › ")}
                </Link>
              </nav>
            )}
            <h1
              className={`text-3xl font-semibold tracking-tight text-balance sm:text-4xl ${fontClass(theme.tokens.headingFont)}`}
            >
              {post.title}
            </h1>
            {post.subtitle && <p className="text-lg text-muted-foreground">{post.subtitle}</p>}
            <p className="text-sm text-muted-foreground">
              {post.author && (
                <>
                  <Link href={`/author/${post.author.slug}`} className="hover:underline">
                    {post.author.name}
                  </Link>
                  {" · "}
                </>
              )}
              <time dateTime={post.publishedAt}>{formatDate(post.publishedAt)}</time>
              {post.readingTimeMin > 0 ? ` · ${post.readingTimeMin} min read` : ""}
            </p>
          </header>

          {post.featuredImage && (
            <figure>
              {/* eslint-disable-next-line @next/next/no-img-element -- library variants are already resized */}
              <img
                src={mediaUrl(post.featuredImage.id, 960)}
                srcSet={mediaSrcSet(post.featuredImage.id)}
                sizes="(min-width: 768px) 720px, 100vw"
                alt={post.featuredImage.alt}
                width={post.featuredImage.width}
                height={post.featuredImage.height}
                fetchPriority="high"
                className="h-auto w-full rounded-[var(--radius)]"
              />
            </figure>
          )}

          {canRead ? (
            <div className={`article-body ${fontClass(theme.tokens.bodyFont)}`}>
              <DocumentContent doc={post.doc} />
            </div>
          ) : (
            <div className="rounded-[var(--radius)] border p-6">
              {post.excerpt && <p className="mb-4">{post.excerpt}</p>}
              <p className="text-muted-foreground">
                This post is for members.{" "}
                <Link
                  href={`/sign-in?next=${encodeURIComponent(post.path)}`}
                  className="font-medium text-foreground underline"
                >
                  Sign in
                </Link>{" "}
                to read it.
              </p>
            </div>
          )}

          {post.tags.length > 0 && (
            <footer>
              <h2 className="sr-only">Tags</h2>
              <ul className="flex flex-wrap gap-2 text-sm">
                {post.tags.map((t) => (
                  <li key={t.slug}>
                    <Link
                      href={`/tag/${t.slug}`}
                      className="rounded-full border px-3 py-1 text-muted-foreground hover:bg-muted"
                    >
                      {t.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </footer>
          )}

          {theme.article.showShare && canRead && post.visibility === "public" && (
            <ShareLinks url={url} title={post.title} />
          )}

          {canRead && (
            <Suspense fallback={<Skeleton className="h-24 w-full" />}>
              <Engagement postId={post.id} path={post.path} />
            </Suspense>
          )}

          {theme.article.showAuthorBox && data.author && (
            <section aria-labelledby="about-author" className="flex flex-col gap-2 rounded-[var(--radius)] border p-5">
              <h2 id="about-author" className="text-sm font-medium text-muted-foreground">
                About the author
              </h2>
              <p className="font-semibold">
                <Link href={`/author/${data.author.slug}`} className="hover:underline">
                  {data.author.displayName}
                </Link>
                {data.author.verified && (
                  <span className="ml-2 rounded-full bg-primary px-2 py-0.5 text-xs font-normal text-primary-foreground">
                    Verified
                  </span>
                )}
              </p>
              {data.author.bio && <p className="text-sm text-muted-foreground">{data.author.bio}</p>}
              <Suspense fallback={<Skeleton className="h-8 w-40" />}>
                <FollowControl author={data.author} nextPath={post.path} />
              </Suspense>
            </section>
          )}

          {(data.previous || data.next) && (
            <nav aria-label="More posts" className="grid gap-4 sm:grid-cols-2">
              {data.previous ? (
                <Link href={data.previous.path} className="rounded-[var(--radius)] border p-4 hover:bg-muted">
                  <span className="block text-xs text-muted-foreground">Previous</span>
                  <span className="font-medium">{data.previous.title}</span>
                </Link>
              ) : (
                <span />
              )}
              {data.next && (
                <Link href={data.next.path} className="rounded-[var(--radius)] border p-4 text-right hover:bg-muted">
                  <span className="block text-xs text-muted-foreground">Next</span>
                  <span className="font-medium">{data.next.title}</span>
                </Link>
              )}
            </nav>
          )}

          {theme.article.showRelated && data.related.length > 0 && (
            <section aria-labelledby="related" className="flex flex-col gap-4">
              <h2 id="related" className="text-xl font-semibold tracking-tight">
                Keep reading
              </h2>
              <PostList posts={data.related} variant={theme.listing.cardVariant} />
            </section>
          )}
        </article>

        {showToc && (
          <aside className="hidden lg:block" aria-label="Table of contents">
            <nav className="sticky top-20 flex flex-col gap-2 text-sm">
              <p className="font-medium">On this page</p>
              <ul className="flex flex-col gap-1.5 border-l pl-3">
                {post.toc.map((h) => (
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
    </>
  );
}

function ArticleSkeleton() {
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4" aria-hidden>
      <Skeleton className="h-10 w-3/4" />
      <Skeleton className="h-4 w-1/3" />
      <Skeleton className="mt-6 h-4 w-full" />
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-4 w-2/3" />
    </div>
  );
}
