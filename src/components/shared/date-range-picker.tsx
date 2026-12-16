"use client";

import { CalendarDays } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { DateRange } from "react-day-picker";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { MAX_RANGE_DAYS } from "@/lib/date-range";
import { formatShortDay } from "@/lib/format";
import { hrefWith, PAGE_KEYS, type ParamValues } from "@/lib/search-params";

/**
 * Date range control writing `from`/`to` (UTC days, inclusive) to the URL. The server
 * validates and clamps whatever arrives (src/lib/date-range.ts).
 *
 * The calendar works in the browser's local dates; days are converted by their
 * year/month/day so a UTC day "2026-12-01" shows as Dec 1 in every time zone.
 */
const PRESETS = [
  { label: "Last 7 days", days: 7 },
  { label: "Last 30 days", days: 30 },
  { label: "Last 90 days", days: 90 },
  { label: "Last 12 months", days: 365 },
] as const;

function isoToLocal(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  return new Date(y, m - 1, d);
}

function localToIso(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function utcTodayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function minusDays(iso: string, days: number): string {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

export function DateRangePicker({ from, to, params }: { from: string; to: string; params: ParamValues }) {
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<DateRange | undefined>({ from: isoToLocal(from), to: isoToLocal(to) });
  const [isPending, startTransition] = useTransition();

  const apply = (nextFrom: string, nextTo: string) => {
    setOpen(false);
    startTransition(() =>
      router.replace(hrefWith(pathname, params, { ...PAGE_KEYS, from: nextFrom, to: nextTo }), { scroll: false }),
    );
  };

  const today = utcTodayIso();
  const draftDays =
    draft?.from && draft.to ? Math.round((draft.to.getTime() - draft.from.getTime()) / 86_400_000) + 1 : 0;

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setDraft({ from: isoToLocal(from), to: isoToLocal(to) });
      }}
    >
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className="justify-start gap-2 font-normal" aria-busy={isPending}>
          <CalendarDays aria-hidden />
          <span>
            {formatShortDay(from)} – {formatShortDay(to)}, {to.slice(0, 4)}
          </span>
          <span className="text-xs text-muted-foreground">UTC</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-auto p-0">
        <div className="flex flex-col sm:flex-row">
          <div className="flex flex-row flex-wrap gap-1 border-b p-2 sm:flex-col sm:border-r sm:border-b-0">
            {PRESETS.map((preset) => (
              <Button
                key={preset.days}
                variant="ghost"
                size="sm"
                className="justify-start"
                onClick={() => apply(minusDays(today, preset.days - 1), today)}
              >
                {preset.label}
              </Button>
            ))}
          </div>
          <div className="flex flex-col">
            <Calendar
              mode="range"
              numberOfMonths={2}
              defaultMonth={draft?.from}
              selected={draft}
              onSelect={setDraft}
              disabled={{ after: isoToLocal(today) }}
              className="hidden sm:block"
            />
            <Calendar
              mode="range"
              numberOfMonths={1}
              defaultMonth={draft?.to}
              selected={draft}
              onSelect={setDraft}
              disabled={{ after: isoToLocal(today) }}
              className="sm:hidden"
            />
            <div className="flex items-center justify-between gap-2 border-t p-2">
              <p className="text-xs text-muted-foreground" role="status">
                {draftDays > MAX_RANGE_DAYS
                  ? `At most ${MAX_RANGE_DAYS} days`
                  : draftDays
                    ? `${draftDays} days`
                    : "Pick a range"}
              </p>
              <Button
                size="sm"
                disabled={!draft?.from || !draft.to || draftDays > MAX_RANGE_DAYS}
                onClick={() => draft?.from && draft.to && apply(localToIso(draft.from), localToIso(draft.to))}
              >
                Apply
              </Button>
            </div>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
