import { describe, expect, it } from "vitest";
import { safeRedirectPath } from "@/lib/safe-redirect";
import { hashPassword, needsRehash, verifyPassword } from "@/server/crypto/password";
import { generateToken, hashToken, hmacIdentifier } from "@/server/crypto/tokens";
import { clientIp, ipPrefix, userAgentSummary } from "@/server/http/client-info";
import { changePasswordSchema, signUpSchema, usernameSchema } from "@/modules/users/shared";

describe("safeRedirectPath", () => {
  it.each([
    ["/account", "/account"],
    ["/content/hello?x=1#top", "/content/hello?x=1#top"],
  ])("allows %s", (input, expected) => expect(safeRedirectPath(input)).toBe(expected));

  it.each([
    "https://evil.com",
    "//evil.com",
    "/\\evil.com",
    "\\\\evil.com",
    "javascript:alert(1)",
    "",
    "account",
    "/a\nb",
    42,
    undefined,
  ])("rejects %j", (input) => expect(safeRedirectPath(input)).toBe("/account"));
});

describe("password hashing", () => {
  it("hashes with argon2id and verifies", async () => {
    const hash = await hashPassword("a-long-enough-password");
    expect(hash.startsWith("$argon2id$")).toBe(true);
    expect(needsRehash(hash)).toBe(false);
    expect(await verifyPassword(hash, "a-long-enough-password")).toBe(true);
    expect(await verifyPassword(hash, "wrong-password-value")).toBe(false);
  });

  it("rejects overlong passwords without hashing", async () => {
    await expect(hashPassword("x".repeat(129))).rejects.toThrow();
    expect(await verifyPassword("$argon2id$whatever", "x".repeat(129))).toBe(false);
  });

  it("treats malformed hashes as non-matching", async () => {
    expect(await verifyPassword("not-a-hash", "anything-here")).toBe(false);
  });
});

describe("tokens", () => {
  it("generates 256-bit url-safe tokens and hashes them deterministically", () => {
    const t = generateToken();
    expect(t).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(generateToken()).not.toBe(t);
    expect(hashToken(t)).toBe(hashToken(t));
    expect(hashToken(t)).toMatch(/^[a-f0-9]{64}$/);
  });

  it("keys identifier hashes by purpose", () => {
    expect(hmacIdentifier("ip", "1.2.3.4")).toBe(hmacIdentifier("ip", "1.2.3.4"));
    expect(hmacIdentifier("ip", "1.2.3.4")).not.toBe(hmacIdentifier("login", "1.2.3.4"));
  });
});

describe("client info", () => {
  it("reads the first forwarded address and validates it", () => {
    expect(clientIp(new Headers({ "x-forwarded-for": "198.51.100.4, 10.0.0.1" }))).toBe("198.51.100.4");
    expect(clientIp(new Headers({ "x-forwarded-for": "not-an-ip" }))).toBeNull();
    expect(clientIp(new Headers())).toBeNull();
  });

  it("truncates to network prefixes", () => {
    expect(ipPrefix("198.51.100.4")).toBe("198.51.100.0/24");
    expect(ipPrefix("2001:db8:abcd:12::1")).toBe("2001:db8:abcd::/48");
    expect(ipPrefix("::1")).toBe("0:0:0::/48");
    expect(ipPrefix(null)).toBeNull();
  });

  it("summarizes user agents", () => {
    expect(userAgentSummary("Mozilla/5.0 (Windows NT 10.0; Win64) AppleWebKit Chrome/130.0 Safari/537.36")).toBe(
      "Chrome on Windows",
    );
    expect(userAgentSummary("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Version/17.0 Mobile Safari/604.1")).toBe(
      "Safari on iOS",
    );
    expect(userAgentSummary(null)).toBe("Unknown device");
  });
});

describe("account schemas", () => {
  it("normalizes and validates usernames", () => {
    expect(usernameSchema.parse("  Jane_Doe ")).toBe("jane_doe");
    for (const bad of ["ab", "_jane", "jane_", "jane-doe", "admin", "a".repeat(31)]) {
      expect(usernameSchema.safeParse(bad).success, bad).toBe(false);
    }
  });

  it("rejects passwords containing the username or email", () => {
    const base = { name: "Jane", username: "janedoe", email: "jane@example.com", website: "" };
    expect(signUpSchema.safeParse({ ...base, password: "janedoe-is-great" }).success).toBe(false);
    expect(signUpSchema.safeParse({ ...base, password: "my-jane-password" }).success).toBe(false);
    expect(signUpSchema.safeParse({ ...base, password: "aaaaaaaaaaaa" }).success).toBe(false);
    expect(signUpSchema.safeParse({ ...base, password: "violet-orbit-canyon" }).success).toBe(true);
  });

  it("rejects a filled honeypot", () => {
    const r = signUpSchema.safeParse({
      name: "Bot",
      username: "botuser",
      email: "b@example.com",
      password: "violet-orbit-canyon",
      website: "http://spam",
    });
    expect(r.success).toBe(false);
  });

  it("requires a different new password", () => {
    expect(
      changePasswordSchema.safeParse({ currentPassword: "same-password-1", newPassword: "same-password-1" }).success,
    ).toBe(false);
  });
});
