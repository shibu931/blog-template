import { describe, expect, it } from "vitest";
import { getRequestId, hasBearerSecret, isSameOrigin, safeEqual } from "@/server/http";

describe("http helpers", () => {
  it("compares secrets in constant time semantics", () => {
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd")).toBe(false);
    expect(safeEqual("abc", "abcd")).toBe(false);
  });

  it("checks bearer secrets", () => {
    const secret = "s".repeat(40);
    expect(hasBearerSecret(new Headers({ authorization: `Bearer ${secret}` }), secret)).toBe(true);
    expect(hasBearerSecret(new Headers({ authorization: `Bearer wrong` }), secret)).toBe(false);
    expect(hasBearerSecret(new Headers({ authorization: secret }), secret)).toBe(false);
    expect(hasBearerSecret(new Headers(), secret)).toBe(false);
  });

  it("validates same-origin requests", () => {
    const app = "https://example.com";
    expect(isSameOrigin(new Headers({ origin: "https://example.com" }), app)).toBe(true);
    expect(isSameOrigin(new Headers({ origin: "https://evil.com" }), app)).toBe(false);
    expect(isSameOrigin(new Headers({ origin: "https://example.com.evil.com" }), app)).toBe(false);
    expect(isSameOrigin(new Headers({ origin: "null" }), app)).toBe(false);
    expect(isSameOrigin(new Headers(), app)).toBe(false);
  });

  it("uses a safe upstream request id or generates one", () => {
    expect(getRequestId(new Headers({ "x-vercel-id": "fra1::abc-123" }))).toBe("fra1::abc-123");
    const generated = getRequestId(new Headers({ "x-request-id": "<script>" }));
    expect(generated).toMatch(/^[0-9a-f-]{36}$/);
  });
});
