import { afterEach, describe, expect, it } from "vitest";
import { env, resetEnvCacheForTests } from "@/env";

describe("env", () => {
  const original = { ...process.env };
  afterEach(() => {
    process.env = { ...original };
    resetEnvCacheForTests();
  });

  it("parses the test environment and applies defaults", () => {
    resetEnvCacheForTests();
    const e = env();
    expect(e.NODE_ENV).toBe("test");
    expect(e.MONGODB_MAX_POOL_SIZE).toBe(5);
    expect(e.STORAGE_DRIVER).toBe("mongo");
  });

  it("strips trailing slashes from APP_URL", () => {
    process.env.APP_URL = "https://example.com///";
    resetEnvCacheForTests();
    expect(env().APP_URL).toBe("https://example.com");
  });

  it("rejects a short CRON_SECRET without echoing its value", () => {
    process.env.CRON_SECRET = "short-secret-value";
    resetEnvCacheForTests();
    expect(() => env()).toThrow(/CRON_SECRET/);
    try {
      env();
    } catch (e) {
      expect((e as Error).message).not.toContain("short-secret-value");
    }
  });

  it("rejects a non-mongodb URI", () => {
    process.env.MONGODB_URI = "postgres://localhost/db";
    resetEnvCacheForTests();
    expect(() => env()).toThrow(/MONGODB_URI/);
  });
});
