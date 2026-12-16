import { Schema } from "mongoose";
import { beforeEach, describe, expect, it } from "vitest";
import { analyticsDb, contentDb, pingDb } from "@/server/db/connections";
import { defineModel } from "@/server/db/model";
import { withTransaction } from "@/server/db/transaction";
import { resetDatabases } from "../support/db";

const Things = defineModel("content", "TestThing", new Schema({ name: { type: String, required: true } }));

describe("database layer", () => {
  beforeEach(async () => {
    await resetDatabases();
    await Things().deleteMany({});
  });

  it("uses separate databases for content and analytics", async () => {
    expect(contentDb().name).toMatch(/^test_content_/);
    expect(analyticsDb().name).toMatch(/^test_analytics_/);
    expect(await pingDb("content")).toBe(true);
    expect(await pingDb("analytics")).toBe(true);
  });

  it("reuses the compiled model and connection", () => {
    expect(Things()).toBe(Things());
    expect(contentDb()).toBe(contentDb());
  });

  it("commits a transaction", async () => {
    const result = await withTransaction(async (session) => {
      await Things().create([{ name: "a" }, { name: "b" }], { session, ordered: true });
      return "ok";
    });
    expect(result).toBe("ok");
    expect(await Things().countDocuments()).toBe(2);
  });

  it("rolls back every write when the transaction throws", async () => {
    await expect(
      withTransaction(async (session) => {
        await Things().create([{ name: "a" }], { session });
        throw new Error("abort");
      }),
    ).rejects.toThrow("abort");
    expect(await Things().countDocuments()).toBe(0);
  });
});
