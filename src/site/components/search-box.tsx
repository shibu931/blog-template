import { Search } from "lucide-react";

/** A plain GET form: works without JavaScript and sends nothing to a third party. */
export function SearchBox({ defaultValue = "", id = "site-search" }: { defaultValue?: string; id?: string }) {
  return (
    <form action="/search" role="search" className="flex items-center gap-2">
      <label htmlFor={id} className="sr-only">
        Search the site
      </label>
      <input
        id={id}
        name="q"
        type="search"
        minLength={2}
        maxLength={100}
        defaultValue={defaultValue}
        placeholder="Search"
        className="site-search-input h-8 w-36 rounded-[var(--radius)] px-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring sm:w-48"
      />
      <button
        type="submit"
        aria-label="Search"
        className="rounded-[var(--radius)] p-1.5 hover:bg-[color-mix(in_oklab,currentColor_12%,transparent)]"
      >
        <Search className="size-4" aria-hidden />
      </button>
    </form>
  );
}
