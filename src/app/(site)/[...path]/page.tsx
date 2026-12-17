import type { Metadata } from "next";
import { notFound, permanentRedirect, redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { notFoundMetadata } from "@/lib/seo";
import { resolveRedirect } from "@/modules/redirects";

/**
 * Catch-all for addresses no page owns. Resolves manager redirects (Phase 11); everything else
 * is a 404. Real routes always win over this one, so a redirect can never hide a page.
 * Under Cache Components the status is streamed (see SECURITY.md "Known limitations").
 */
export const metadata: Metadata = notFoundMetadata;

export default function CatchAll({ params }: PageProps<"/[...path]">) {
  return (
    <Suspense fallback={null}>
      <Resolve params={params} />
    </Suspense>
  );
}

async function Resolve({ params }: Pick<PageProps<"/[...path]">, "params">): Promise<never> {
  await connection();
  const { path } = await params;
  const target = await resolveRedirect(`/${path.join("/")}`);
  if (!target) notFound();
  if (target.type === 301) permanentRedirect(target.to);
  redirect(target.to);
}
