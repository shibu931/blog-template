import { describe, expect, it } from "vitest";
import { z } from "zod";
import { AppError, errors, isExpectedError, toActionError, toHttpResponse } from "@/server/errors";

describe("errors", () => {
  it("maps AppError to a client-safe action error", () => {
    const err = errors.validation("Bad title", { title: ["Too short"] });
    expect(toActionError(err)).toEqual({
      code: "VALIDATION",
      message: "Bad title",
      fieldErrors: { title: ["Too short"] },
    });
  });

  it("maps ZodError to VALIDATION with dotted field paths", () => {
    const result = z.object({ seo: z.object({ title: z.string().min(3) }) }).safeParse({ seo: { title: "a" } });
    expect(result.success).toBe(false);
    const mapped = toActionError(result.error);
    expect(mapped.code).toBe("VALIDATION");
    expect(Object.keys(mapped.fieldErrors ?? {})).toEqual(["seo.title"]);
  });

  it("hides internal error details", () => {
    const mapped = toActionError(new Error("E11000 duplicate key collection: secret.users"));
    expect(mapped).toEqual({ code: "INTERNAL", message: "Something went wrong. Please try again." });
    expect(JSON.stringify(mapped)).not.toContain("secret");
  });

  it("classifies expected vs unexpected errors", () => {
    expect(isExpectedError(errors.notFound())).toBe(true);
    expect(isExpectedError(new AppError("INTERNAL", "x"))).toBe(false);
    expect(isExpectedError(new TypeError("boom"))).toBe(false);
  });

  it("produces HTTP responses with status and Retry-After", async () => {
    const res = toHttpResponse(errors.rateLimited(42));
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("42");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({
      error: { code: "RATE_LIMITED", message: "Too many requests. Try again later." },
    });

    expect(toHttpResponse(new Error("x")).status).toBe(500);
    expect(toHttpResponse(errors.forbidden()).status).toBe(403);
  });
});
