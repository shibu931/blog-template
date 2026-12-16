import { describe, expect, it } from "vitest";
import { eachDay, formatIsoDay, MAX_RANGE_DAYS, parseIsoDay, previousRange, resolveDayRange } from "@/lib/date-range";

const NOW = new Date("2026-12-16T13:45:00.000Z");
const day = (d: Date) => formatIsoDay(d);

describe("date ranges", () => {
  it("defaults to the last 30 days ending today (UTC)", () => {
    const r = resolveDayRange({}, NOW);
    expect(day(r.from)).toBe("2026-11-17");
    expect(day(r.to)).toBe("2026-12-16");
    expect(r.toExclusive.toISOString()).toBe("2026-12-17T00:00:00.000Z");
    expect(r.days).toBe(30);
  });

  it("accepts a valid range", () => {
    const r = resolveDayRange({ from: "2026-12-01", to: "2026-12-07" }, NOW);
    expect([day(r.from), day(r.to), r.days]).toEqual(["2026-12-01", "2026-12-07", 7]);
  });

  it("rejects malformed and impossible dates", () => {
    expect(parseIsoDay("2026-02-31")).toBeNull();
    expect(parseIsoDay("2026-2-1")).toBeNull();
    expect(parseIsoDay("2026-12-01T00:00")).toBeNull();
    expect(parseIsoDay(undefined)).toBeNull();
    expect(day(resolveDayRange({ from: "garbage", to: "nope" }, NOW).to)).toBe("2026-12-16");
  });

  it("clamps the future, swaps reversed bounds and caps the span", () => {
    expect(day(resolveDayRange({ from: "2026-12-10", to: "2027-01-10" }, NOW).to)).toBe("2026-12-16");
    const swapped = resolveDayRange({ from: "2026-12-10", to: "2026-12-01" }, NOW);
    expect([day(swapped.from), day(swapped.to)]).toEqual(["2026-12-01", "2026-12-10"]);
    const long = resolveDayRange({ from: "2020-01-01", to: "2026-12-16" }, NOW);
    expect(long.days).toBe(MAX_RANGE_DAYS);
    expect(day(long.to)).toBe("2026-12-16");
  });

  it("lists every day and computes the previous period", () => {
    const r = resolveDayRange({ from: "2026-12-01", to: "2026-12-03" }, NOW);
    expect(eachDay(r)).toEqual(["2026-12-01", "2026-12-02", "2026-12-03"]);
    const p = previousRange(r);
    expect([day(p.from), day(p.to), p.days]).toEqual(["2026-11-28", "2026-11-30", 3]);
  });
});
