import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  escapeRegExp,
  flattenSearchParams,
  hrefWith,
  lenient,
  PAGE_KEYS,
  tableParamsSchema,
} from "@/lib/search-params";

describe("search params", () => {
  it("flattens repeated keys to their first value", () => {
    expect(flattenSearchParams({ a: ["1", "2"], b: "x", c: undefined })).toEqual({ a: "1", b: "x", c: undefined });
  });

  it("builds stable hrefs, dropping empty values", () => {
    expect(hrefWith("/admin/users", { q: "ann", role: "admin" }, { role: undefined, sort: "name" })).toBe(
      "/admin/users?q=ann&sort=name",
    );
    expect(hrefWith("/x", { b: "2", a: "1" })).toBe("/x?a=1&b=2");
    expect(hrefWith("/x", { q: "" })).toBe("/x");
    expect(hrefWith("/x", { q: "a&b=c" })).toBe("/x?q=a%26b%3Dc");
  });

  it("drops pagination when other params change", () => {
    expect(hrefWith("/x", { after: "abc", q: "a" }, { ...PAGE_KEYS, q: "b" })).toBe("/x?q=b");
  });

  it("parses table params leniently", () => {
    const schema = tableParamsSchema({
      sortFields: ["createdAt", "name"],
      defaultSort: "createdAt",
      defaultDir: "desc",
    });
    expect(schema.parse({})).toEqual({ sort: "createdAt", dir: "desc", after: undefined, before: undefined });
    expect(schema.parse({ sort: "password", dir: "sideways", after: "not valid!" })).toEqual({
      sort: "createdAt",
      dir: "desc",
      after: undefined,
      before: undefined,
    });
    expect(schema.parse({ sort: "name", dir: "asc", before: "abc_-1" })).toMatchObject({
      sort: "name",
      dir: "asc",
      before: "abc_-1",
    });
  });

  it("lenient fields never fail the parse", () => {
    const schema = z.object({ n: lenient(z.coerce.number().int().min(1)) });
    expect(schema.parse({ n: "abc" })).toEqual({ n: undefined });
    expect(schema.parse({ n: "3" })).toEqual({ n: 3 });
  });

  it("escapes regex metacharacters", () => {
    const text = "a.b*c(d)[e]^$|?+\\";
    expect(new RegExp(`^${escapeRegExp(text)}$`).test(text)).toBe(true);
    expect(new RegExp(escapeRegExp(".*")).test("abc")).toBe(false);
  });
});
