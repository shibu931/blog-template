import { Suspense, type ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { SiteFrame } from "@/site/components/site-frame";

/**
 * Public pages share one frame (header, footer, theme variables). The frame reads the
 * theme at request time (cached by the `theme` tag) and streams in behind a skeleton.
 */
export default function SiteLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-6" aria-hidden>
          <Skeleton className="h-8 w-40" />
          <Skeleton className="mt-8 h-40 w-full" />
        </div>
      }
    >
      <SiteFrame>{children}</SiteFrame>
    </Suspense>
  );
}
