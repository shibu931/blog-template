/**
 * Temporary home page for the foundation phase. Replaced by the theme-driven homepage
 * section renderer in Phase 7.
 */
export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-3 px-6 py-24">
      <h1 className="text-2xl font-semibold tracking-tight">Nothing published yet</h1>
      <p className="text-muted-foreground">
        This site is being set up. Articles will appear here once they are published.
      </p>
    </main>
  );
}
