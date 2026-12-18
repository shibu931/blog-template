import type { Metadata } from "next";
import { notFound, permanentRedirect, redirect } from "next/navigation";
import { connection } from "next/server";
import { cache, Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { DocumentContent } from "@/editor/render";
import { env } from "@/env";
import { listingMetadata, notFoundMetadata } from "@/lib/seo";
import { ContactForm } from "@/modules/messages/components/contact-form";
import { resolveRedirect } from "@/modules/redirects";
import { fontClass } from "@/modules/themes/shared";
import { getSiteTheme } from "@/site/components/site-frame";
import { loadPublicPage } from "@/site/data";

/**
 * Catch-all for addresses no other route owns: a published page at /slug (pages module),
 * else a manager redirect (Phase 11), else a 404. Real routes always win over this one, and
 * page addresses can never take an application route (RESERVED_PAGE_SLUGS).
 * Under Cache Components the status is streamed (see SECURITY.md "Known limitations").
 */
const lookup = cache(async (path: string[]) => {
  await connection();
  return path.length === 1 ? loadPublicPage(path[0]!.toLowerCase()) : null;
});

export async function generateMetadata({ params }: PageProps<"/[...path]">): Promise<Metadata> {
  const { path } = await params;
  const page = await lookup(path);
  if (!page) return notFoundMetadata;
  const theme = await getSiteTheme();
  return listingMetadata(
    {
      title: page.seoTitle || page.title,
      description: page.seoDescription,
      path: `/${page.slug}`,
      noindex: page.noindex,
    },
    theme.site,
    env().APP_URL,
  );
}

export default function CatchAll({ params }: PageProps<"/[...path]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Resolve params={params} />
    </Suspense>
  );
}

async function Resolve({ params }: Pick<PageProps<"/[...path]">, "params">) {
  const { path } = await params;
  const page = await lookup(path);
  if (page) return <StaticPage page={page} />;
  const target = await resolveRedirect(`/${path.join("/")}`);
  if (!target) notFound();
  if (target.type === 301) permanentRedirect(target.to);
  redirect(target.to);
}

async function StaticPage({ page }: { page: NonNullable<Awaited<ReturnType<typeof lookup>>> }) {
  const theme = await getSiteTheme();
  const wide = page.layout === "wide";
  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-12 sm:px-6">
      <article
        className="mx-auto flex w-full min-w-0 flex-col gap-8"
        style={wide ? undefined : { maxWidth: "var(--site-content-width)" }}
      >
        {page.layout === "no-title" ? (
          <h1 className="sr-only">{page.title}</h1>
        ) : (
          <h1
            className={`text-3xl font-semibold tracking-tight text-balance sm:text-4xl ${fontClass(theme.tokens.headingFont)}`}
          >
            {page.title}
          </h1>
        )}
        <div className={`article-body ${fontClass(theme.tokens.bodyFont)}`}>
          <DocumentContent doc={page.body} />
        </div>
        {page.contactForm && (
          <section aria-label="Contact form" className="flex flex-col gap-4">
            <ContactForm page={page.slug} />
          </section>
        )}
      </article>
    </main>
  );
}

function PageSkeleton() {
  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-12 sm:px-6">
      <Skeleton className="mb-6 h-10 w-2/3" />
      <Skeleton className="h-64 w-full" />
    </main>
  );
}
