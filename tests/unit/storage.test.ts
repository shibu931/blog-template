import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { assertSafeKey, createLocalStorage, type StorageAdapter } from "@/server/storage";

describe("local storage adapter", () => {
  let dir: string;
  let store: StorageAdapter;

  beforeAll(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "blog-storage-"));
    store = createLocalStorage(dir);
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("round-trips and deletes objects", async () => {
    const body = new TextEncoder().encode("hello");
    await store.put("media/2026/12/a.txt", body, { contentType: "text/plain" });
    expect(new TextDecoder().decode((await store.get("media/2026/12/a.txt"))!)).toBe("hello");
    await store.delete("media/2026/12/a.txt");
    expect(await store.get("media/2026/12/a.txt")).toBeNull();
  });

  it.each(["../etc/passwd", "a/../../b", "/abs/path", "a//b", "", "a\\b", "..", "%2e%2e/x"])(
    "rejects unsafe key %j",
    (key) => {
      expect(() => assertSafeKey(key)).toThrow();
    },
  );
});
