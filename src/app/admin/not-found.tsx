import Link from "next/link";
import { Button } from "@/components/ui/button";

/** Also shown for pages the user lacks permission for (their existence is not disclosed). */
export default function AdminNotFound() {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-3 py-16 text-center">
      <h1 className="text-lg font-semibold">Page not found</h1>
      <p className="text-sm text-muted-foreground">It may have moved, or your role may not include it.</p>
      <Button asChild variant="outline">
        <Link href="/admin">Back to overview</Link>
      </Button>
    </div>
  );
}
