import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect, redirect } from "next/navigation";
import { connection } from "next/server";
import { cache, Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { DocumentContent } from "@/editor/render";
import { formatDate } from "@/lib/format";
import { getAuth } from "@/modules/auth";
import { getPublicPostBySlug } from "@/modules/posts";

/**
 * Minimal public article page (Phase 4) so published posts can be read and slug redirects
 * work. The themed public site, caching and structured data come in Phase 7; see
 * DEVELOPMENT_PROGRESS.md for the status-code limitation of request-time rendering.
 * Only the `live` copy is ever read here (posts/public.ts), never drafts.
 */

/** Request-time lookup (visibility depends on the current time), shared by metadata and page. */
const lookup = cache(async (slug: string) => {
  await connection();
  return getPublicPostBySlug(slug);
});

export async function generateMetadata({ params }: PageProps<"/content/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const result = await lookup(slug);
  if (result.kind !== "post") return { title: "Not found", robots: { index: false, follow: false } };
  const { post } = result;
  const noindex = post.seo.noindex || post.visibility !== "public";
  return {
    title: post.seo.title || post.title,
    description: post.seo.description || post.excerpt || undefined,
    alternates: { canonical: post.seo.canonicalUrl || post.path },
    robots: noindex ? { index: false, follow: true } : undefined,
    openGraph: {
      type: "article",
      title: post.seo.title || post.title,
      description: post.seo.description || post.excerpt || undefined,
      publishedTime: post.publishedAt,
      modifiedTime: post.updatedAt,
      authors: post.author ? [post.author.name] : undefined,
      tags: post.tags.map((t) => t.name),
    },
  };
}

export default function ContentPage({ params }: PageProps<"/content/[slug]">) {
  return (
    <main className="mx-auto w-full max-w-2xl flex-1 px-6 py-16">
      <Suspense fallback={<ArticleSkeleton />}>
        <Article params={params} />
      </Suspense>
    </main>
  );
}

async function Article({ params }: Pick<PageProps<"/content/[slug]">, "params">) {
  const { slug } = await params;
  const result = await lookup(slug);
  if (result.kind === "redirect") {
    if (result.permanent) permanentRedirect(result.to);
    redirect(result.to);
  }
  if (result.kind === "missing") notFound();
  const { post } = result;
  const membersOnly = post.visibility === "members";
  const signedIn = membersOnly ? !!(await getAuth()) : true;

  return (
    <article className="flex flex-col gap-8">
      <header className="flex flex-col gap-3">
        {post.category && (
          <nav aria-label="Breadcrumb" className="text-sm text-muted-foreground">
            {post.category.breadcrumb.join(" › ")}
          </nav>
        )}
        <h1 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">{post.title}</h1>
        {post.subtitle && <p className="text-lg text-muted-foreground">{post.subtitle}</p>}
        <p className="text-sm text-muted-foreground">
          {post.author ? `${post.author.name} · ` : ""}
          <time dateTime={post.publishedAt}>{formatDate(post.publishedAt)}</time>
          {post.readingTimeMin > 0 ? ` · ${post.readingTimeMin} min read` : ""}
        </p>
      </header>
      {signedIn ? (
        <div className="article-body">
          <DocumentContent doc={post.doc} />
        </div>
      ) : (
        <div className="rounded-lg border p-6">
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
              <li key={t.slug} className="rounded-full border px-3 py-1 text-muted-foreground">
                {t.name}
              </li>
            ))}
          </ul>
        </footer>
      )}
    </article>
  );
}

function ArticleSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-hidden>
      <Skeleton className="h-10 w-3/4" />
      <Skeleton className="h-4 w-1/3" />
      <Skeleton className="mt-6 h-4 w-full" />
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-4 w-2/3" />
    </div>
  );
}
