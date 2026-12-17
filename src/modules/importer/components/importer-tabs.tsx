import Link from "next/link";
import { Button } from "@/components/ui/button";

const TABS = [
  { href: "/admin/importer", label: "Import story" },
  { href: "/admin/importer/history", label: "Import history" },
  { href: "/admin/importer/sources", label: "Source profiles" },
] as const;

export function ImporterTabs({ current }: { current: (typeof TABS)[number]["href"] }) {
  return (
    <nav aria-label="Story Importer" className="flex flex-wrap gap-2">
      {TABS.map((t) => (
        <Button key={t.href} asChild size="sm" variant={t.href === current ? "default" : "outline"}>
          <Link href={t.href} aria-current={t.href === current ? "page" : undefined}>
            {t.label}
          </Link>
        </Button>
      ))}
    </nav>
  );
}
