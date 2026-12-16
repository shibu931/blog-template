import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import type { ReactNode } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatCompact, formatNumber, percentChange } from "@/lib/format";
import { cn } from "@/lib/utils";

export interface StatDelta {
  current: number;
  previous: number;
  /** Named comparison period, e.g. "previous 30 days". */
  periodLabel: string;
  /** Whether an increase is good (green) or bad (red). */
  upIsGood?: boolean;
}

/**
 * Stat tile: label, value (compact above 10,000), optional change vs a named period.
 * The change carries an arrow icon and a sign, so direction never relies on color alone.
 */
export function StatCard({
  label,
  value,
  delta,
  footer,
}: {
  label: string;
  value: number;
  delta?: StatDelta;
  footer?: ReactNode;
}) {
  return (
    <Card className="gap-2">
      <CardHeader>
        <CardTitle className="text-sm font-medium text-muted-foreground">{label}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-1">
        <p className="text-3xl font-semibold tracking-tight" title={formatNumber(value)}>
          {value >= 10_000 ? formatCompact(value) : formatNumber(value)}
        </p>
        {delta && <DeltaLine {...delta} />}
        {footer && <div className="text-xs text-muted-foreground">{footer}</div>}
      </CardContent>
    </Card>
  );
}

function DeltaLine({ current, previous, periodLabel, upIsGood = true }: StatDelta) {
  const pct = percentChange(current, previous);
  if (pct === null) {
    return <p className="text-xs text-muted-foreground">No data for the {periodLabel} to compare</p>;
  }
  const rounded = Math.round(pct);
  const direction = rounded > 0 ? "up" : rounded < 0 ? "down" : "flat";
  const good = direction === "flat" ? null : (direction === "up") === upIsGood;
  const Icon = direction === "up" ? ArrowUpRight : direction === "down" ? ArrowDownRight : Minus;
  return (
    <p className="flex items-center gap-1 text-xs text-muted-foreground">
      <span
        className={cn(
          "inline-flex items-center gap-0.5 font-medium",
          good === true && "text-emerald-700 dark:text-emerald-400",
          good === false && "text-red-700 dark:text-red-400",
        )}
      >
        <Icon aria-hidden className="size-3.5" />
        {rounded > 0 ? "+" : ""}
        {rounded}%
      </span>
      <span>vs {periodLabel}</span>
    </p>
  );
}
