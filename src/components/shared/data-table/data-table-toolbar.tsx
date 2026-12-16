"use client";

import { Search, X } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { hrefWith, PAGE_KEYS, type ParamValues } from "@/lib/search-params";

export interface ToolbarFilter {
  /** URL key. */
  param: string;
  label: string;
  options: { value: string; label: string }[];
}

const ALL = "__all__";

/**
 * Search box + filter selects that write to the URL (the server re-renders the table).
 * Any change resets pagination.
 */
export function DataTableToolbar({
  params,
  searchParam,
  searchLabel,
  filters = [],
}: {
  params: ParamValues;
  searchParam?: string;
  searchLabel?: string;
  filters?: ToolbarFilter[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [isPending, startTransition] = useTransition();
  const current = searchParam ? (params[searchParam] ?? "") : "";
  const [text, setText] = useState(current);
  const lastPushed = useRef(current);

  const navigate = (changes: ParamValues) =>
    startTransition(() => router.replace(hrefWith(pathname, params, { ...PAGE_KEYS, ...changes }), { scroll: false }));

  // Debounced search.
  useEffect(() => {
    if (!searchParam || text === lastPushed.current) return;
    const timer = setTimeout(() => {
      lastPushed.current = text;
      navigate({ [searchParam]: text.trim() || undefined });
    }, 350);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- navigate is recreated each render
  }, [text, searchParam]);

  const activeFilters = filters.some((f) => params[f.param]) || !!current;

  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center" aria-busy={isPending}>
      {searchParam && (
        <div className="relative sm:w-72">
          <Search aria-hidden className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
          <Input
            type="search"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={searchLabel}
            aria-label={searchLabel}
            className="pl-8"
            maxLength={100}
          />
        </div>
      )}
      {filters.map((filter) => (
        <Select
          key={filter.param}
          value={params[filter.param] ?? ALL}
          onValueChange={(value) => navigate({ [filter.param]: value === ALL ? undefined : value })}
        >
          <SelectTrigger className="sm:w-44" aria-label={filter.label}>
            <SelectValue placeholder={filter.label} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All {filter.label.toLowerCase()}</SelectItem>
            {filter.options.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ))}
      {activeFilters && (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            setText("");
            lastPushed.current = "";
            navigate(
              Object.fromEntries(
                [searchParam, ...filters.map((f) => f.param)].filter(Boolean).map((k) => [k!, undefined]),
              ),
            );
          }}
        >
          <X aria-hidden />
          Reset
        </Button>
      )}
    </div>
  );
}
