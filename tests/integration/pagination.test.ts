import { Types } from "mongoose";
import { beforeEach, describe, expect, it } from "vitest";
import { AuditLogs } from "@/modules/audit";
import { cursorPaginate, decodeCursor, encodeCursor } from "@/server/db/pagination";
import { resetDatabases } from "../support/db";

type Row = { _id: Types.ObjectId; at: Date; action: string } & Record<string, unknown>;

/** 23 rows; groups of 3 share the same timestamp to exercise tie-breaking on _id. */
async function seed(): Promise<Row[]> {
  const base = Date.parse("2026-12-01T00:00:00.000Z");
  const docs = Array.from({ length: 23 }, (_, i) => ({
    _id: new Types.ObjectId(),
    at: new Date(base + Math.floor(i / 3) * 60_000),
    action: i % 2 ? "odd" : "even",
    targetType: "test",
  }));
  await AuditLogs().insertMany(docs);
  return docs as unknown as Row[];
}

const page = (req: Partial<Parameters<typeof cursorPaginate>[2]>, filter: Record<string, unknown> = {}) =>
  cursorPaginate<Row>(AuditLogs(), filter, { sortField: "at", sortDir: "desc", limit: 5, ...req });

const expectedOrder = (rows: Row[], dir: "asc" | "desc") =>
  [...rows]
    .sort((a, b) => a.at.getTime() - b.at.getTime() || a._id.toString().localeCompare(b._id.toString()))
    [dir === "asc" ? "slice" : "reverse"]()
    .map((r) => r._id.toString());

describe("cursor pagination", () => {
  beforeEach(resetDatabases);

  it.each(["desc", "asc"] as const)("walks forward through every row exactly once (%s)", async (dir) => {
    const rows = await seed();
    const seen: string[] = [];
    let after: string | null = null;
    let pages = 0;
    do {
      const p = await page({ sortDir: dir, after });
      seen.push(...p.items.map((r) => r._id.toString()));
      expect(p.prevCursor === null).toBe(pages === 0);
      after = p.nextCursor;
      pages++;
    } while (after);
    expect(pages).toBe(5);
    expect(seen).toEqual(expectedOrder(rows, dir));
  });

  it("walks backward to the same pages", async () => {
    await seed();
    const forward = [await page({})];
    while (forward.at(-1)!.nextCursor) forward.push(await page({ after: forward.at(-1)!.nextCursor }));

    let current = forward.at(-1)!;
    for (let i = forward.length - 2; i >= 0; i--) {
      const prev = await page({ before: current.prevCursor });
      expect(prev.items.map((r) => r._id.toString())).toEqual(forward[i]!.items.map((r) => r._id.toString()));
      expect(prev.nextCursor).not.toBeNull();
      current = prev;
    }
    expect(current.prevCursor).toBeNull();
  });

  it("applies the filter together with the cursor", async () => {
    const rows = await seed();
    const first = await page({ limit: 4 }, { action: "odd" });
    const second = await page({ limit: 4, after: first.nextCursor }, { action: "odd" });
    const odd = [...first.items, ...second.items];
    expect(odd.every((r) => r.action === "odd")).toBe(true);
    expect(new Set(odd.map((r) => r._id.toString())).size).toBe(8);
    expect(rows.filter((r) => r.action === "odd")).toHaveLength(11);
  });

  it("ignores tampered cursors and cursors for another sort field", async () => {
    await seed();
    const first = await page({});
    const ids = (p: { items: Row[] }) => p.items.map((r) => r._id.toString());
    for (const bad of ["garbage", "e30", encodeCursor("action", "x", new Types.ObjectId().toString())]) {
      expect(ids(await page({ after: bad }))).toEqual(ids(first));
    }
    expect(
      decodeCursor(Buffer.from('{"f":"at","t":"d","v":"not a date","id":"x"}').toString("base64url"), "at"),
    ).toBeNull();
    expect(
      decodeCursor(
        Buffer.from('{"f":"at","t":"n","v":{"$gt":1},"id":"0123456789abcdef01234567"}').toString("base64url"),
        "at",
      ),
    ).toBeNull();
  });

  it("round-trips cursor values", () => {
    const id = new Types.ObjectId().toString();
    const date = new Date("2026-12-16T01:02:03.004Z");
    expect(decodeCursor(encodeCursor("at", date, id), "at")).toEqual({ value: date, id: new Types.ObjectId(id) });
    expect(decodeCursor(encodeCursor("name", "Zoë", id), "name")?.value).toBe("Zoë");
    expect(decodeCursor(encodeCursor("n", 42, id), "n")?.value).toBe(42);
  });
});
