"use client";

import { useEffect, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getRealtimeAction } from "../actions";
import type { RealtimeReport } from "../shared";

/** Visitors in the last 5 minutes and page views per minute over the last 30. Polls every 15 s. */
export function RealtimePanel() {
  const [data, setData] = useState<RealtimeReport | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      void getRealtimeAction({}).then((res) => {
        if (!cancelled && res.ok) setData(res.data);
      });
    load();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, 15_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  const max = Math.max(1, ...(data?.perMinute ?? [1]));
  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">Right now</CardTitle>
        <CardDescription>Last 30 minutes. Refreshes every 15 seconds.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <p className="text-3xl font-semibold tracking-tight" aria-live="polite">
          {data ? data.activeVisitors : "—"}{" "}
          <span className="text-sm font-normal text-muted-foreground">visitors in the last 5 minutes</span>
        </p>
        <div className="flex h-12 items-end gap-0.5" role="img" aria-label="Page views per minute, last 30 minutes">
          {(data?.perMinute ?? new Array<number>(30).fill(0)).map((v, i) => (
            <div
              key={i}
              className="flex-1 rounded-t-sm bg-primary/70"
              style={{ height: `${Math.max(4, (v / max) * 100)}%` }}
              title={`${v} views`}
            />
          ))}
        </div>
        {data && data.topPages.length > 0 && (
          <ul className="flex flex-col gap-1 text-sm">
            {data.topPages.map((p) => (
              <li key={p.path} className="flex justify-between gap-4">
                <span className="truncate">{p.path}</span>
                <span className="text-muted-foreground tabular-nums">{p.views}</span>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
