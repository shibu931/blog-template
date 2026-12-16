import { describe, expect, it } from "vitest";
import { baselineCsp, generateNonce, strictCsp } from "@/lib/csp";

const directive = (csp: string, name: string) => csp.split("; ").find((d) => d.startsWith(`${name} `)) ?? "";

describe("content security policy", () => {
  it("strict policy allows scripts only by nonce", () => {
    const csp = strictCsp("abc123==", false);
    const scripts = directive(csp, "script-src");
    expect(scripts).toBe("script-src 'self' 'nonce-abc123==' 'strict-dynamic'");
    expect(scripts).not.toContain("unsafe-inline");
    expect(scripts).not.toContain("unsafe-eval");
    expect(directive(csp, "frame-ancestors")).toBe("frame-ancestors 'none'");
    expect(directive(csp, "object-src")).toBe("object-src 'none'");
    expect(csp).toContain("upgrade-insecure-requests");
  });

  it("dev adds unsafe-eval (React error overlay) and skips upgrade-insecure-requests", () => {
    const csp = strictCsp("n", true);
    expect(directive(csp, "script-src")).toContain("'unsafe-eval'");
    expect(csp).not.toContain("upgrade-insecure-requests");
  });

  it("baseline policy is used for prerendered public pages", () => {
    const csp = baselineCsp(false);
    expect(directive(csp, "script-src")).toBe("script-src 'self' 'unsafe-inline'");
    expect(csp).not.toContain("nonce-");
    expect(directive(csp, "form-action")).toBe("form-action 'self'");
  });

  it("frames only the video embed origins, in both policies", () => {
    for (const csp of [baselineCsp(false), strictCsp("n", false)]) {
      expect(directive(csp, "frame-src")).toBe("frame-src https://www.youtube-nocookie.com https://player.vimeo.com");
    }
  });

  it("nonces are random 128-bit base64 values", () => {
    const nonces = new Set(Array.from({ length: 200 }, generateNonce));
    expect(nonces.size).toBe(200);
    for (const n of nonces) expect(n).toMatch(/^[A-Za-z0-9+/]{22}==$/);
  });
});
