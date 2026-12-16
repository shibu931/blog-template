"use client";

import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Unexpected errors inside the dashboard. The digest matches the server log entry. */
export default function AdminError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <div role="alert" className="mx-auto flex max-w-md flex-col items-center gap-3 py-16 text-center">
      <AlertTriangle aria-hidden className="size-8 text-muted-foreground" />
      <h1 className="text-lg font-semibold">Something went wrong</h1>
      <p className="text-sm text-muted-foreground">
        This page could not be loaded. Try again; if it keeps happening, share this reference with an administrator.
      </p>
      {error.digest && <code className="rounded bg-muted px-2 py-1 text-xs">{error.digest}</code>}
      <Button onClick={() => retry()}>Try again</Button>
    </div>
  );
}
