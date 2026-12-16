"use client";

import { useSyncExternalStore } from "react";
import { formatDateTime, formatRelative } from "@/lib/format";

const MINUTE = 60_000;

function subscribe(onChange: () => void): () => void {
  const timer = setInterval(onChange, MINUTE);
  return () => clearInterval(timer);
}
// Rounded to the minute so the snapshot is stable between ticks.
const getNow = () => Math.floor(Date.now() / MINUTE) * MINUTE;
const getServerNow = () => null;

/**
 * "3 hours ago", with the exact UTC time as tooltip. The server (and hydration) render the
 * absolute time, then the client switches to relative text: no hydration mismatch.
 */
export function RelativeTime({ date, className }: { date: Date | string; className?: string }) {
  const now = useSyncExternalStore(subscribe, getNow, getServerNow);
  const iso = typeof date === "string" ? date : date.toISOString();
  const absolute = formatDateTime(iso);
  return (
    <time dateTime={iso} title={absolute} className={className}>
      {now === null ? absolute : formatRelative(iso, now)}
    </time>
  );
}
