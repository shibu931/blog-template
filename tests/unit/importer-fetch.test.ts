import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { Agent, fetch, MockAgent } from "undici";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { waybackAdapter, WAYBACK_RATE } from "@/modules/importer/adapters/wayback";
import { liveAdapter } from "@/modules/importer/adapters/live";
import { createGuardedLookup, decodeHtml, safeFetch, SafeFetchError } from "@/modules/importer/fetch/safe-fetch";
import type { DetectedSource } from "@/modules/importer/shared";
import { parseWayback } from "@/modules/importer/url";
import { resetMemoryRateLimitStoreForTests } from "@/server/rate-limit";

const HTML = { "content-type": "text/html; charset=utf-8" };
const page = (words = 50) => `<html><body><p>${"word ".repeat(words)}</p></body></html>`;
let mock: MockAgent;

beforeEach(() => {
  mock = new MockAgent();
  mock.disableNetConnect();
  resetMemoryRateLimitStoreForTests();
});
afterEach(async () => {
  await mock.close();
});

const allowAll = () => null;

describe("connect-time address guard (SSRF, DNS rebinding)", () => {
  it("refuses names that resolve to private, loopback or metadata addresses", async () => {
    const fake = (address: string, family = 4) => createGuardedLookup((_h, _o, cb) => cb(null, [{ address, family }]));
    const call = (lookup: ReturnType<typeof createGuardedLookup>) =>
      new Promise<{ err: NodeJS.ErrnoException | null; address: unknown }>((resolve) =>
        lookup("evil.example", { all: false }, (err, address) => resolve({ err, address })),
      );
    for (const ip of ["127.0.0.1", "10.0.0.5", "192.168.1.10", "169.254.169.254", "100.64.1.1"]) {
      expect((await call(fake(ip))).err?.code).toBe("EBLOCKEDADDRESS");
    }
    expect((await call(fake("::1", 6))).err?.code).toBe("EBLOCKEDADDRESS");
    expect((await call(fake("::ffff:127.0.0.1", 6))).err?.code).toBe("EBLOCKEDADDRESS");
    const ok = await call(fake("93.184.216.34"));
    expect(ok.err).toBeNull();
    expect(ok.address).toBe("93.184.216.34");
  });

  it("refuses a mix of public and private answers (rebinding-style)", async () => {
    const lookup = createGuardedLookup((_h, _o, cb) =>
      cb(null, [
        { address: "93.184.216.34", family: 4 },
        { address: "127.0.0.1", family: 4 },
      ]),
    );
    const err = await new Promise<NodeJS.ErrnoException | null>((r) => lookup("x.example", { all: true }, (e) => r(e)));
    expect(err?.code).toBe("EBLOCKEDADDRESS");
  });

  it("blocks a real connection to localhost at socket level", async () => {
    const server = createServer((_req, res) => res.end("secret"));
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const port = (server.address() as AddressInfo).port;
    const agent = new Agent({ connect: { lookup: createGuardedLookup() as never } });
    try {
      await expect(fetch(`http://localhost:${port}/`, { dispatcher: agent })).rejects.toMatchObject({
        cause: { code: "EBLOCKEDADDRESS" },
      });
    } finally {
      await agent.close();
      server.close();
    }
  });
});

describe("safeFetch", () => {
  it("returns HTML and the request chain", async () => {
    mock.get("https://site.example").intercept({ path: "/a" }).reply(200, page(), { headers: HTML });
    const res = await safeFetch("https://site.example/a", { allow: allowAll, dispatcher: mock });
    expect(res.status).toBe(200);
    expect(res.html).toContain("word");
    expect(res.chain).toEqual([{ url: "https://site.example/a", status: 200 }]);
  });

  it("re-validates every redirect and refuses unsafe destinations", async () => {
    const site = mock.get("https://site.example");
    site.intercept({ path: "/r1" }).reply(301, "", { headers: { location: "/r2" } });
    site.intercept({ path: "/r2" }).reply(302, "", { headers: { location: "https://elsewhere.example/x" } });
    const allow = (u: URL) => (u.hostname === "site.example" ? null : "off-site");
    await expect(safeFetch("https://site.example/r1", { allow, dispatcher: mock })).rejects.toMatchObject({
      code: "not_allowed",
    });

    site
      .intercept({ path: "/to-metadata" })
      .reply(302, "", { headers: { location: "http://169.254.169.254/latest/meta-data/" } });
    await expect(
      safeFetch("https://site.example/to-metadata", { allow: allowAll, dispatcher: mock }),
    ).rejects.toMatchObject({ code: "bad_url" });

    site.intercept({ path: "/to-port" }).reply(302, "", { headers: { location: "http://site.example:8080/" } });
    await expect(
      safeFetch("https://site.example/to-port", { allow: allowAll, dispatcher: mock }),
    ).rejects.toMatchObject({ code: "bad_url" });

    site.intercept({ path: "/to-file" }).reply(302, "", { headers: { location: "file:///etc/passwd" } });
    await expect(
      safeFetch("https://site.example/to-file", { allow: allowAll, dispatcher: mock }),
    ).rejects.toMatchObject({ code: "bad_url" });
  });

  it("stops redirect loops", async () => {
    const site = mock.get("https://site.example");
    site
      .intercept({ path: "/loop" })
      .reply(302, "", { headers: { location: "/loop" } })
      .persist();
    await expect(safeFetch("https://site.example/loop", { allow: allowAll, dispatcher: mock })).rejects.toMatchObject({
      code: "too_many_redirects",
    });
  });

  it("enforces the size limit and content type", async () => {
    const site = mock.get("https://site.example");
    site.intercept({ path: "/big" }).reply(200, "x".repeat(2000), { headers: HTML });
    await expect(
      safeFetch("https://site.example/big", { allow: allowAll, dispatcher: mock, maxBytes: 1000 }),
    ).rejects.toMatchObject({ code: "too_large" });
    site.intercept({ path: "/declared" }).reply(200, "x", { headers: { ...HTML, "content-length": "999999999" } });
    await expect(
      safeFetch("https://site.example/declared", { allow: allowAll, dispatcher: mock }),
    ).rejects.toMatchObject({ code: "too_large" });
    site.intercept({ path: "/zip" }).reply(200, "PK", { headers: { "content-type": "application/zip" } });
    await expect(safeFetch("https://site.example/zip", { allow: allowAll, dispatcher: mock })).rejects.toMatchObject({
      code: "not_html",
    });
  });

  it("rejects invalid addresses before any request", async () => {
    for (const bad of [
      "ftp://site.example/",
      "http://user:pw@site.example/",
      "http://127.0.0.1/",
      "javascript:alert(1)",
    ]) {
      await expect(safeFetch(bad, { allow: allowAll, dispatcher: mock })).rejects.toBeInstanceOf(SafeFetchError);
    }
  });

  it("decodes legacy charsets", () => {
    const bytes = new Uint8Array([0x93, 0x48, 0x69, 0x94, 0x20, 0x97]); // “Hi” — in windows-1252
    expect(decodeHtml(bytes, "text/html; charset=windows-1252")).toBe("“Hi” —");
    const meta = new TextEncoder().encode('<meta charset="iso-8859-1">');
    expect(decodeHtml(new Uint8Array([...meta, 0xe9]), "text/html")).toMatch(/é$/);
  });
});

const source = (snapshot: string): DetectedSource => {
  const ref = parseWayback(snapshot)!;
  return {
    kind: "wayback",
    fetchUrl: ref.rawUrl,
    originalUrl: ref.originalUrl,
    originalHost: new URL(ref.originalUrl).hostname,
    snapshotTimestamp: ref.timestamp,
    snapshotUrl: ref.snapshotUrl,
    sourceId: null,
    sourceName: null,
  };
};
const SNAP = "https://web.archive.org/web/20150601000000/http://stories.example/lake-house/";

describe("Wayback adapter", () => {
  it("retrieves the raw snapshot (id_ form)", async () => {
    mock
      .get("https://web.archive.org")
      .intercept({ path: "/web/20150601000000id_/http://stories.example/lake-house/" })
      .reply(200, page(), { headers: HTML });
    const out = await waybackAdapter({ dispatcher: mock }).retrieve(source(SNAP));
    expect(out.ok).toBe(true);
  });

  it("never silently switches to another capture", async () => {
    mock
      .get("https://web.archive.org")
      .intercept({ path: "/web/20150601000000id_/http://stories.example/lake-house/" })
      .reply(302, "", {
        headers: { location: "https://web.archive.org/web/20160203000000id_/http://stories.example/lake-house/" },
      });
    mock
      .get("https://web.archive.org")
      .intercept({ path: "/web/20160203000000id_/http://stories.example/lake-house/" })
      .reply(200, page(), { headers: HTML });
    const out = await waybackAdapter({ dispatcher: mock }).retrieve(source(SNAP));
    expect(out).toMatchObject({
      ok: false,
      problem: { code: "snapshot_changed", alternatives: [{ timestamp: "20160203000000" }] },
    });
  });

  it("reports archived redirects to other pages instead of following them", async () => {
    mock
      .get("https://web.archive.org")
      .intercept({ path: "/web/20150601000000id_/http://stories.example/lake-house/" })
      .reply(302, "", {
        headers: { location: "https://web.archive.org/web/20150601000000id_/http://stories.example/" },
      });
    mock
      .get("https://web.archive.org")
      .intercept({ path: "/web/20150601000000id_/http://stories.example/" })
      .reply(200, page(), { headers: HTML });
    const out = await waybackAdapter({ dispatcher: mock }).retrieve(source(SNAP));
    expect(out).toMatchObject({ ok: false, problem: { code: "archived_redirect" } });
  });

  it("refuses redirects that leave the archive", async () => {
    mock
      .get("https://web.archive.org")
      .intercept({ path: "/web/20150601000000id_/http://stories.example/lake-house/" })
      .reply(302, "", { headers: { location: "http://stories.example/lake-house/" } });
    const out = await waybackAdapter({ dispatcher: mock }).retrieve(source(SNAP));
    expect(out).toMatchObject({ ok: false, problem: { code: "not_allowed" } });
  });

  it("detects missing snapshots and offers the closest capture", async () => {
    mock
      .get("https://web.archive.org")
      .intercept({ path: "/web/20150601000000id_/http://stories.example/lake-house/" })
      .reply(404, page(5), { headers: HTML });
    mock
      .get("https://archive.org")
      .intercept({ path: (p) => p.startsWith("/wayback/available") })
      .reply(
        200,
        JSON.stringify({
          archived_snapshots: {
            closest: {
              available: true,
              status: "200",
              timestamp: "20140101000000",
              url: "http://web.archive.org/web/20140101000000/http://stories.example/lake-house/",
            },
          },
        }),
        { headers: { "content-type": "application/json" } },
      );
    const out = await waybackAdapter({ dispatcher: mock }).retrieve(source(SNAP));
    expect(out).toMatchObject({
      ok: false,
      problem: {
        code: "missing_snapshot",
        alternatives: [
          {
            timestamp: "20140101000000",
            url: "https://web.archive.org/web/20140101000000/http://stories.example/lake-house/",
          },
        ],
      },
    });
  });

  it("reports the archive as unavailable", async () => {
    mock
      .get("https://web.archive.org")
      .intercept({ path: "/web/20150601000000id_/http://stories.example/lake-house/" })
      .reply(503, "busy", { headers: HTML });
    const out = await waybackAdapter({ dispatcher: mock }).retrieve(source(SNAP));
    expect(out).toMatchObject({ ok: false, problem: { code: "archive_unavailable" } });
  });

  it("rate-limits requests to the archive", async () => {
    mock
      .get("https://web.archive.org")
      .intercept({ path: "/web/20150601000000id_/http://stories.example/lake-house/" })
      .reply(200, page(), { headers: HTML })
      .persist();
    const adapter = waybackAdapter({ dispatcher: mock });
    for (let i = 0; i < WAYBACK_RATE.limit; i++) expect((await adapter.retrieve(source(SNAP))).ok).toBe(true);
    expect(await adapter.retrieve(source(SNAP))).toMatchObject({ ok: false, problem: { code: "rate_limited" } });
  });
});

describe("live adapter (authorized site)", () => {
  const live: DetectedSource = {
    kind: "live",
    fetchUrl: "https://stories.example/a",
    originalUrl: "https://stories.example/a",
    originalHost: "stories.example",
    snapshotTimestamp: null,
    snapshotUrl: null,
    sourceId: null,
    sourceName: null,
  };

  it("fetches pages on the authorized domain only", async () => {
    mock
      .get("https://stories.example")
      .intercept({ path: "/a" })
      .reply(302, "", { headers: { location: "https://www.stories.example/a2" } });
    mock.get("https://www.stories.example").intercept({ path: "/a2" }).reply(200, page(), { headers: HTML });
    expect((await liveAdapter("stories.example", { dispatcher: mock }).retrieve(live)).ok).toBe(true);

    mock
      .get("https://stories.example")
      .intercept({ path: "/a" })
      .reply(302, "", { headers: { location: "https://parking.example/" } });
    expect(await liveAdapter("stories.example", { dispatcher: mock }).retrieve(live)).toMatchObject({
      ok: false,
      problem: { code: "not_allowed" },
    });
  });
});
