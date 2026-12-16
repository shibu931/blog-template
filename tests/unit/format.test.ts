import { describe, expect, it } from "vitest";
import { formatDateTime, formatRelative, formatShortDay, percentChange } from "@/lib/format";

describe("formatting", () => {
  it("formats in UTC regardless of the machine time zone", () => {
    expect(formatDateTime("2026-12-16T23:30:00.000Z")).toBe("Dec 16, 2026, 11:30 PM UTC");
    expect(formatShortDay("2026-12-01")).toBe("Dec 1");
  });

  it("formats relative times", () => {
    const now = Date.parse("2026-12-16T12:00:00.000Z");
    expect(formatRelative("2026-12-16T11:59:30.000Z", now)).toBe("just now");
    expect(formatRelative("2026-12-16T09:00:00.000Z", now)).toBe("3 hours ago");
    expect(formatRelative("2026-12-15T12:00:00.000Z", now)).toBe("yesterday");
  });

  it("computes change vs a previous period, with no baseline as null", () => {
    expect(percentChange(15, 10)).toBe(50);
    expect(percentChange(5, 10)).toBe(-50);
    expect(percentChange(5, 0)).toBeNull();
  });
});
