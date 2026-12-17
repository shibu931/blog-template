import Link from "next/link";
import { formatDate } from "@/lib/format";
import { mediaSrcSet, mediaUrl } from "@/lib/media-url";
import { fontClass, type ThemeConfig } from "@/modules/themes/shared";

/**
 * Pieces of the public article template, shared by the public article page and the editor
 * preview so a draft is previewed exactly as readers will see it.
 */

export interface ArticleHeaderProps {
  theme: ThemeConfig;
  title: string;
  subtitle: string;
  category: { path: string; breadcrumb: string[] } | null;
  /** Without a slug the name is shown unlinked (an author without a public profile yet). */
  author: { name: string; slug: string | null } | null;
  /** ISO date; null for a post not published yet. */
  publishedAt: string | null;
  readingTimeMin: number;
}

export function ArticleHeader({
  theme,
  title,
  subtitle,
  category,
  author,
  publishedAt,
  readingTimeMin,
}: ArticleHeaderProps) {
  const meta = [
    publishedAt ? <time dateTime={publishedAt}>{formatDate(publishedAt)}</time> : "Not published",
    readingTimeMin > 0 ? `${readingTimeMin} min read` : null,
  ].filter(Boolean);
  return (
    <header className="flex flex-col gap-3">
      {category && (
        <nav aria-label="Breadcrumb" className="text-sm text-muted-foreground">
          <Link href={`/category/${category.path}`} className="hover:underline">
            {category.breadcrumb.join(" › ")}
          </Link>
        </nav>
      )}
      <h1
        className={`text-3xl font-semibold tracking-tight text-balance sm:text-4xl ${fontClass(theme.tokens.headingFont)}`}
      >
        {title}
      </h1>
      {subtitle && <p className="text-lg text-muted-foreground">{subtitle}</p>}
      <p className="text-sm text-muted-foreground">
        {author && (
          <>
            {author.slug ? (
              <Link href={`/author/${author.slug}`} className="hover:underline">
                {author.name}
              </Link>
            ) : (
              author.name
            )}
            {" · "}
          </>
        )}
        {meta.map((m, i) => (
          <span key={i}>
            {i > 0 && " · "}
            {m}
          </span>
        ))}
      </p>
    </header>
  );
}

export function ArticleFeaturedImage({
  image,
}: {
  image: { id: string; alt: string; width: number; height: number } | null;
}) {
  if (!image) return null;
  return (
    <figure>
      {/* eslint-disable-next-line @next/next/no-img-element -- library variants are already resized */}
      <img
        src={mediaUrl(image.id, 960)}
        srcSet={mediaSrcSet(image.id)}
        sizes="(min-width: 768px) 720px, 100vw"
        alt={image.alt}
        width={image.width}
        height={image.height}
        fetchPriority="high"
        className="h-auto w-full rounded-[var(--radius)]"
      />
    </figure>
  );
}

export function ArticleTags({ tags }: { tags: { name: string; slug: string }[] }) {
  if (tags.length === 0) return null;
  return (
    <footer>
      <h2 className="sr-only">Tags</h2>
      <ul className="flex flex-wrap gap-2 text-sm">
        {tags.map((t) => (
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
  );
}
