import Link from "next/link";
import { formatDate } from "@/lib/format";
import { mediaSrcSet, mediaUrl } from "@/lib/media-url";
import type { PublicPostSummaryDTO } from "@/modules/posts/shared";
import { fontClass, type ThemeConfig } from "@/modules/themes/shared";

type Variant = ThemeConfig["listing"]["cardVariant"];
type HeadingFont = ThemeConfig["tokens"]["headingFont"];

function Meta({ post }: { post: PublicPostSummaryDTO }) {
  return (
    <p className="text-sm text-muted-foreground">
      {post.author ? (
        <>
          <Link href={`/author/${post.author.slug}`} className="hover:underline">
            {post.author.name}
          </Link>
          {" · "}
        </>
      ) : null}
      <time dateTime={post.publishedAt}>{formatDate(post.publishedAt)}</time>
      {post.readingTimeMin > 0 ? ` · ${post.readingTimeMin} min read` : ""}
      {post.category ? (
        <>
          {" · "}
          <Link href={`/category/${post.category.path}`} className="hover:underline">
            {post.category.name}
          </Link>
        </>
      ) : null}
    </p>
  );
}

function Cover({ post, className }: { post: PublicPostSummaryDTO; className?: string }) {
  const image = post.featuredImage;
  if (!image) return null;
  return (
    <Link href={post.path} tabIndex={-1} aria-hidden className={`post-cover ${className ?? ""}`}>
      {/* eslint-disable-next-line @next/next/no-img-element -- library variants are already resized */}
      <img
        src={mediaUrl(image.id, 480)}
        srcSet={mediaSrcSet(image.id)}
        sizes="(min-width: 640px) 320px, 100vw"
        alt=""
        width={image.width}
        height={image.height}
        loading="lazy"
        decoding="async"
        className="aspect-[16/9] w-full object-cover"
      />
    </Link>
  );
}

/**
 * The line under a card's title: the author's excerpt when there is one, otherwise the
 * opening of the story (one line, cut with an ellipsis).
 */
function Preview({ post, className = "" }: { post: PublicPostSummaryDTO; className?: string }) {
  if (post.excerpt) return <p className={`text-muted-foreground ${className}`}>{post.excerpt}</p>;
  if (!post.snippet) return null;
  return (
    <p className={`post-snippet line-clamp-1 text-muted-foreground ${className}`} data-testid="post-snippet">
      {post.snippet}
    </p>
  );
}

/** One post in a list. The variant comes from the theme. */
export function PostCard({
  post,
  variant,
  headingFont = "sans",
}: {
  post: PublicPostSummaryDTO;
  variant: Variant;
  /** The theme's heading font, so card titles match the section headings. */
  headingFont?: HeadingFont;
}) {
  const font = fontClass(headingFont);
  const title = (
    <Link href={post.path} className="hover:underline">
      {post.title}
    </Link>
  );
  switch (variant) {
    case "text":
      return (
        <article className="flex flex-col gap-1">
          <h3 className={`text-lg font-semibold tracking-tight ${font}`}>{title}</h3>
          <Preview post={post} className="text-sm" />
          <Meta post={post} />
        </article>
      );
    case "compact":
      return (
        <article className="flex items-baseline justify-between gap-4 border-b py-2">
          <h3 className="min-w-0 font-medium">{title}</h3>
          <time dateTime={post.publishedAt} className="shrink-0 text-sm text-muted-foreground">
            {formatDate(post.publishedAt)}
          </time>
        </article>
      );
    case "horizontal":
      return (
        <article className="post-card post-card-horizontal grid gap-2 sm:grid-cols-[10rem_1fr] sm:gap-6">
          {post.featuredImage ? <Cover post={post} /> : <Meta post={post} />}
          <div className="flex flex-col gap-1.5">
            <h3 className={`text-xl font-semibold tracking-tight ${font}`}>{title}</h3>
            <Preview post={post} />
          </div>
        </article>
      );
    default:
      return (
        <article className="post-card flex flex-col gap-3 rounded-[var(--radius)] border p-5">
          <Cover post={post} />
          <h3 className={`text-xl font-semibold tracking-tight ${font}`}>{title}</h3>
          <Preview post={post} />
          <Meta post={post} />
        </article>
      );
  }
}

/** Grid classes for a chosen number of columns (literal, so Tailwind sees them). */
export const COLUMN_CLASSES: Record<1 | 2 | 3 | 4, string> = {
  1: "grid gap-6",
  2: "grid gap-6 sm:grid-cols-2",
  3: "grid gap-6 sm:grid-cols-2 lg:grid-cols-3",
  4: "grid gap-6 sm:grid-cols-2 lg:grid-cols-4",
};

export function PostList({
  posts,
  variant,
  headingFont,
  columns = null,
}: {
  posts: PublicPostSummaryDTO[];
  variant: Variant;
  headingFont?: HeadingFont;
  /** A fixed number of columns (homepage sections); null keeps the variant's own layout. */
  columns?: 1 | 2 | 3 | 4 | null;
}) {
  const layout = columns
    ? COLUMN_CLASSES[columns]
    : variant === "classic"
      ? "grid gap-4 sm:grid-cols-2"
      : "flex flex-col gap-6";
  return (
    <ul className={layout}>
      {posts.map((post) => (
        <li key={post.id}>
          <PostCard post={post} variant={variant} headingFont={headingFont} />
        </li>
      ))}
    </ul>
  );
}
