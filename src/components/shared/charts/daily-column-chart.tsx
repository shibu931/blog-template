"use client";

import { Table2 } from "lucide-react";
import { useState } from "react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { Button } from "@/components/ui/button";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { formatCompact, formatNumber, formatShortDay } from "@/lib/format";

/**
 * One series of daily counts as columns (single hue, no legend), with a hover tooltip and
 * a table view. Colors: categorical slot 1 (validated reference palette), separate light
 * and dark steps. Columns are capped at 24px with 4px rounded tops, square at the baseline;
 * gridlines are hairline and recessive.
 */
const SERIES_COLOR = { light: "#257de0", dark: "#338ced" };

export interface DailyPoint {
  day: string;
  count: number;
}

export function DailyColumnChart({
  data,
  seriesLabel,
  caption,
}: {
  data: DailyPoint[];
  /** Name of the measure, e.g. "Sign-ups". */
  seriesLabel: string;
  /** Accessible description of the chart. */
  caption: string;
}) {
  const [showTable, setShowTable] = useState(false);
  const config = { count: { label: seriesLabel, theme: SERIES_COLOR } } satisfies ChartConfig;
  const max = Math.max(0, ...data.map((d) => d.count));

  return (
    <div className="flex flex-col gap-2">
      <div className="flex justify-end">
        <Button variant="ghost" size="sm" onClick={() => setShowTable((v) => !v)} aria-pressed={showTable}>
          <Table2 aria-hidden />
          {showTable ? "Show chart" : "Show table"}
        </Button>
      </div>
      {showTable ? (
        <div className="max-h-72 overflow-y-auto rounded-md border">
          <table className="w-full text-sm">
            <caption className="sr-only">{caption}</caption>
            <thead className="sticky top-0 bg-background">
              <tr className="border-b text-left text-muted-foreground">
                <th scope="col" className="px-3 py-2 font-medium">
                  Day (UTC)
                </th>
                <th scope="col" className="px-3 py-2 text-right font-medium">
                  {seriesLabel}
                </th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {data.map((d) => (
                <tr key={d.day} className="border-b last:border-0">
                  <td className="px-3 py-1.5">{d.day}</td>
                  <td className="px-3 py-1.5 text-right">{formatNumber(d.count)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <figure>
          <figcaption className="sr-only">{caption}</figcaption>
          <ChartContainer config={config} className="aspect-auto h-64 w-full">
            <BarChart data={data} margin={{ top: 8, right: 4, left: 0, bottom: 0 }} barCategoryGap="20%">
              <CartesianGrid vertical={false} strokeWidth={1} />
              <XAxis
                dataKey="day"
                tickLine={false}
                axisLine={false}
                tickMargin={8}
                minTickGap={24}
                tickFormatter={(value: string) => formatShortDay(value)}
              />
              <YAxis
                allowDecimals={false}
                tickLine={false}
                axisLine={false}
                width={40}
                domain={[0, max === 0 ? 1 : "auto"]}
                tickFormatter={(value: number) => (max >= 10_000 ? formatCompact(value) : formatNumber(value))}
              />
              <ChartTooltip
                cursor={{ fillOpacity: 0.5 }}
                content={
                  <ChartTooltipContent
                    labelFormatter={(_, payload) => {
                      const day = (payload?.[0]?.payload as DailyPoint | undefined)?.day;
                      return day ? `${formatShortDay(day)}, ${day.slice(0, 4)}` : "";
                    }}
                  />
                }
              />
              <Bar dataKey="count" fill="var(--color-count)" radius={[4, 4, 0, 0]} maxBarSize={24} />
            </BarChart>
          </ChartContainer>
        </figure>
      )}
    </div>
  );
}
