import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense, type CSSProperties, type ReactNode } from "react";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { env } from "@/env";
import { formatDate } from "@/lib/format";
import { mediaSrcSet, mediaUrl } from "@/lib/media-url";
import { organizationJsonLd, websiteJsonLd } from "@/lib/jsonld";
import { listingMetadata } from "@/lib/seo";
import { getSettings } from "@/modules/settings";
import { JsonLd } from "@/site/components/json-ld";
import { fontClass, type HomeSection, type ThemeConfig } from "@/modules/themes/shared";
import { COLUMN_CLASSES, PostList } from "@/site/components/post-card";
import { getSiteTheme } from "@/site/components/site-frame";
import {
  currentMinute,
  loadCategoryLinks,
  loadCategoryTiles,
  loadFeaturedAuthors,
  loadLatestPosts,
  loadPostsByIds,
} from "@/site/data";

export async function generateMetadata(): Promise<Metadata> {
  await connection();
  const theme = await getSiteTheme();
  return {
    ...listingMetadata(
      { title: theme.site.name, description: theme.site.description, path: "/" },
      theme.site,
      env().APP_URL,
    ),
    title: { absolute: theme.site.name },
  };
}

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-2 px-4 py-6 sm:px-6">
      <Suspense fallback={<Skeleton className="h-64 w-full" />}>
        <Sections />
      </Suspense>
    </main>
  );
}

async function Sections() {
  await connection();
  const theme = await getSiteTheme();
  const sections = theme.homepage.sections.filter((s) => s.enabled);
  const minute = currentMinute();
  const rendered = await Promise.all(sections.map((s) => renderSection(s, theme, minute)));
  const visible = rendered.filter((node) => node !== null);
  const seo = await getSettings("seo");
  const org = { name: theme.site.name, description: theme.site.description, sameAs: seo.sameAs };
  const title = (
    <>
      <JsonLd data={[organizationJsonLd(org, env().APP_URL), websiteJsonLd(org, env().APP_URL)]} />
      <h1 className="sr-only">{theme.site.name}</h1>
    </>
  );
  if (visible.length === 0) {
    return (
      <>
        {title}
        <p className="text-muted-foreground">
          Nothing is published yet. Posts will appear here once they are published.
        </p>
      </>
    );
  }
  return (
    <>
      {title}
      {visible}
    </>
  );
}

function Heading({ section, theme }: { section: HomeSection; theme: ThemeConfig }) {
  if (!section.heading) return null;
  return (
    <h2 className={`text-2xl font-semibold tracking-tight ${fontClass(theme.tokens.headingFont)}`}>
      {section.heading}
    </h2>
  );
}

type Columns = 1 | 2 | 3 | 4;

/**
 * The frame every section sits in: spacing, background (plain, tinted, accent colour or an
 * image), alignment of its heading and text, and an optional card style of its own. On accent
 * and image backgrounds, lists sit on a panel in page colours so cards stay readable.
 */
function SectionFrame({
  section,
  theme,
  label,
  head,
  children,
}: {
  section: HomeSection;
  theme: ThemeConfig;
  label: string;
  head?: ReactNode;
  children?: ReactNode;
}) {
  const { style } = section;
  const image = style.background === "image" && style.image ? style.image : null;
  const css = image ? ({ "--section-image": `url("${mediaUrl(image.mediaId, 1920)}")` } as CSSProperties) : undefined;
  const background = style.background === "image" && !image ? "plain" : style.background;
  return (
    <section
      key={section.id}
      aria-label={section.heading ? undefined : label}
      data-section-type={section.type}
      data-section-cards={style.cardStyle === "theme" ? undefined : style.cardStyle}
      className={`site-section site-section-${background} site-space-${style.spacing} ${style.align === "center" ? "site-section-center" : ""} site-reveal`}
      style={css}
    >
      <div className="site-section-inner flex flex-col gap-4">
        {(section.heading || head) && (
          <div className="site-section-head flex flex-col gap-3">
            <Heading section={section} theme={theme} />
            {head}
          </div>
        )}
        {children && <div className="site-section-panel">{children}</div>}
      </div>
    </section>
  );
}

const columnsOf = (section: HomeSection, fallback: Columns | null): Columns | null =>
  (section.style.columns as Columns | null) ?? fallback;

async function renderSection(section: HomeSection, theme: ThemeConfig, minute: number) {
  switch (section.type) {
    case "hero": {
      const [post] = await loadLatestPosts(1, null, minute);
      if (!post) return null;
      const cover = post.featuredImage;
      return (
        <SectionFrame key={section.id} section={{ ...section, heading: "" }} theme={theme} label="Featured">
          <div className="flex flex-col">
            {cover && (
              <Link href={post.path} tabIndex={-1} aria-hidden className="site-hero-media">
                {/* eslint-disable-next-line @next/next/no-img-element -- library variants are already resized */}
                <img
                  src={mediaUrl(cover.id, 1920)}
                  srcSet={mediaSrcSet(cover.id)}
                  sizes="(min-width: 1024px) 1000px, 100vw"
                  alt=""
                  width={cover.width}
                  height={cover.height}
                  fetchPriority="high"
                />
              </Link>
            )}
            <div className="site-hero-text flex flex-col gap-3">
              <p className="site-hero-eyebrow text-sm font-medium text-primary">{section.heading || "Newest"}</p>
              <h2
                className={`site-hero-title text-4xl font-semibold tracking-tight text-balance sm:text-5xl ${fontClass(theme.tokens.headingFont)}`}
              >
                <Link href={post.path} className="hover:underline">
                  {post.title}
                </Link>
              </h2>
              {post.excerpt && <p className="max-w-prose text-lg text-muted-foreground">{post.excerpt}</p>}
              <p className="text-sm text-muted-foreground">
                {post.author ? `${post.author.name} · ` : ""}
                <time dateTime={post.publishedAt}>{formatDate(post.publishedAt)}</time>
                {post.readingTimeMin > 0 ? ` · ${post.readingTimeMin} min read` : ""}
              </p>
            </div>
          </div>
        </SectionFrame>
      );
    }
    case "latest":
    case "category-feed":
    case "posts": {
      const posts =
        section.type === "posts"
          ? await loadPostsByIds(section.postIds, minute)
          : await loadLatestPosts(section.limit, section.type === "category-feed" ? section.categoryId : null, minute);
      if (posts.length === 0) return null;
      return (
        <SectionFrame key={section.id} section={section} theme={theme} label="Posts">
          <div className="flex flex-col gap-4">
            <PostList
              posts={posts}
              variant={theme.listing.cardVariant}
              headingFont={theme.tokens.headingFont}
              columns={columnsOf(section, null)}
            />
            {section.type !== "posts" && (
              <Link href="/content" className="text-sm underline underline-offset-4">
                All posts
              </Link>
            )}
          </div>
        </SectionFrame>
      );
    }
    case "popular-categories": {
      const categories = await loadCategoryLinks(section.limit, minute);
      if (categories.length === 0) return null;
      return (
        <SectionFrame key={section.id} section={section} theme={theme} label="Categories">
          <ul className={`flex flex-wrap gap-2 ${section.style.align === "center" ? "justify-center" : ""}`}>
            {categories.map((c) => (
              <li key={c.path}>
                <Link
                  href={`/category/${c.path}`}
                  className="site-chip inline-block rounded-full border px-4 py-1.5 text-sm hover:bg-muted"
                >
                  {c.name} <span className="text-muted-foreground">({c.count})</span>
                </Link>
              </li>
            ))}
          </ul>
        </SectionFrame>
      );
    }
    case "category-grid": {
      const tiles = await loadCategoryTiles(section.categoryIds, section.limit, minute);
      if (tiles.length === 0) return null;
      return (
        <SectionFrame key={section.id} section={section} theme={theme} label="Categories">
          <ul className={COLUMN_CLASSES[columnsOf(section, 3)!]}>
            {tiles.map((c) => (
              <li key={c.path}>
                <Link
                  href={`/category/${c.path}`}
                  className="site-tile flex h-full flex-col gap-1.5 rounded-[var(--radius)] border p-5 hover:bg-muted/40"
                >
                  <span className={`text-lg font-semibold tracking-tight ${fontClass(theme.tokens.headingFont)}`}>
                    {c.name}
                  </span>
                  {c.description && <span className="line-clamp-2 text-sm text-muted-foreground">{c.description}</span>}
                  <span className="mt-auto text-xs text-muted-foreground">
                    {c.count} {c.count === 1 ? "post" : "posts"}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </SectionFrame>
      );
    }
    case "featured-authors": {
      const authors = await loadFeaturedAuthors(section.limit, minute);
      if (authors.length === 0) return null;
      return (
        <SectionFrame key={section.id} section={section} theme={theme} label="Authors">
          <ul className={COLUMN_CLASSES[columnsOf(section, 3)!]}>
            {authors.map((a) => (
              <li key={a.id} className="site-tile flex flex-col gap-1 rounded-[var(--radius)] border p-4">
                <Link href={`/author/${a.slug}`} className="font-medium hover:underline">
                  {a.displayName}
                  {a.verified && <span className="ml-2 text-xs text-primary">Verified</span>}
                </Link>
                {a.bio && <p className="line-clamp-2 text-sm text-muted-foreground">{a.bio}</p>}
                <p className="text-xs text-muted-foreground">
                  {a.postCount} {a.postCount === 1 ? "post" : "posts"}
                </p>
              </li>
            ))}
          </ul>
        </SectionFrame>
      );
    }
    case "text": {
      const paragraphs = section.text
        .split(/\n\s*\n/)
        .map((p) => p.trim())
        .filter(Boolean);
      const onAccent = section.style.background === "accent";
      return (
        <SectionFrame
          key={section.id}
          section={section}
          theme={theme}
          label="Introduction"
          head={
            <>
              {paragraphs.map((p, i) => (
                <p key={i} className="site-section-text max-w-prose text-lg leading-relaxed whitespace-pre-line">
                  {p}
                </p>
              ))}
              {section.button.label && section.button.href && (
                <div>
                  <Link
                    href={section.button.href}
                    data-slot="button"
                    className={buttonVariants({ variant: onAccent ? "secondary" : "default", size: "lg" })}
                  >
                    {section.button.label}
                  </Link>
                </div>
              )}
            </>
          }
        />
      );
    }
    case "divider":
      return (
        <div
          key={section.id}
          className={`site-section site-space-${section.style.spacing}`}
          data-section-type="divider"
          aria-hidden={section.divider === "space" || undefined}
        >
          {section.divider === "line" ? <hr className="site-divider" /> : null}
        </div>
      );
  }
}
