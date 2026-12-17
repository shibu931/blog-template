import "server-only";
import { lookup as dnsLookup, type LookupAddress, type LookupOptions } from "node:dns";
import { Agent, fetch, type Dispatcher } from "undici";
import { isBlockedIp } from "@/server/ssrf";
import { checkUrlShape } from "../url";

/**
 * Fetches one untrusted page for the importer.
 *
 * - Address check at connect time: the IP the socket actually connects to is the one that was
 *   validated (no DNS-rebinding window). Loopback, private, link-local, CGNAT, multicast and
 *   reserved ranges are refused, for IPv4 and IPv6.
 * - Every hop is re-validated (protocol, port, credentials, allow-list); at most 5 redirects.
 * - Total time limit, response size limit, HTML content types only.
 * - No cookies, no credentials, no JavaScript: the body is only read as bytes.
 */

export type FetchErrorCode =
  | "blocked_address"
  | "not_allowed"
  | "bad_url"
  | "timeout"
  | "too_large"
  | "not_html"
  | "too_many_redirects"
  | "network";

export class SafeFetchError extends Error {
  constructor(
    readonly code: FetchErrorCode,
    message: string,
    readonly url?: string,
  ) {
    super(message);
    this.name = "SafeFetchError";
  }
}

type LookupCallback = (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void;
type LookupFn = (hostname: string, options: LookupOptions, callback: LookupCallback) => void;

/** Wraps a DNS lookup so connections to blocked addresses fail before any byte is sent. */
export function createGuardedLookup(base: LookupFn = dnsLookup as unknown as LookupFn): LookupFn {
  return (hostname, options, callback) => {
    base(hostname, { ...options, all: true }, (err, addresses) => {
      if (err) return callback(err, "");
      const list = addresses as LookupAddress[];
      if (list.length === 0 || list.some((a) => isBlockedIp(a.address))) {
        const blocked = Object.assign(new Error(`Refused to connect to a non-public address for ${hostname}.`), {
          code: "EBLOCKEDADDRESS",
        });
        return callback(blocked, "");
      }
      if (options.all) return callback(null, list);
      callback(null, list[0]!.address, list[0]!.family);
    });
  };
}

let guardedAgent: Agent | null = null;
function defaultDispatcher(): Agent {
  return (guardedAgent ??= new Agent({
    connect: { lookup: createGuardedLookup() as never, timeout: 10_000 },
    headersTimeout: 15_000,
    bodyTimeout: 15_000,
  }));
}

export interface SafeFetchOptions {
  /** Return a reason string to refuse a URL (checked for the first request and every redirect). */
  allow: (url: URL) => string | null;
  maxBytes?: number;
  timeoutMs?: number;
  maxRedirects?: number;
  /** Expected body type (default html). */
  expect?: "html" | "json";
  /** Tests only: a dispatcher without the address guard, to reach a local fixture server. */
  dispatcher?: Dispatcher;
}

export interface SafeFetchResult {
  /** Every address requested, in order (first = submitted, last = final). */
  chain: { url: string; status: number }[];
  finalUrl: string;
  status: number;
  contentType: string;
  html: string;
  bytes: number;
}

export const DEFAULT_MAX_BYTES = 5 * 1024 * 1024;

export async function safeFetch(input: string, options: SafeFetchOptions): Promise<SafeFetchResult> {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const maxRedirects = options.maxRedirects ?? 5;
  const deadline = Date.now() + (options.timeoutMs ?? 20_000);
  const chain: SafeFetchResult["chain"] = [];
  let current = input;

  for (let hop = 0; ; hop++) {
    const problem = checkUrlShape(current);
    if (problem) throw new SafeFetchError("bad_url", "The address is not allowed.", current);
    const url = new URL(current);
    const refused = options.allow(url);
    if (refused) throw new SafeFetchError("not_allowed", refused, current);
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new SafeFetchError("timeout", "The source took too long to respond.", current);

    let res: Awaited<ReturnType<typeof fetch>>;
    try {
      res = await fetch(url, {
        method: "GET",
        redirect: "manual",
        dispatcher: options.dispatcher ?? defaultDispatcher(),
        signal: AbortSignal.timeout(remaining),
        headers: {
          accept: options.expect === "json" ? "application/json" : "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1",
          "user-agent": "StoryImporter/1.0 (authorized archival import)",
        },
      });
    } catch (err) {
      throw toFetchError(err, current);
    }
    chain.push({ url: current, status: res.status });

    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      void res.body?.cancel().catch(() => undefined);
      if (hop >= maxRedirects)
        throw new SafeFetchError("too_many_redirects", "The source redirected too many times.", current);
      current = new URL(res.headers.get("location")!, url).toString();
      continue;
    }

    const contentType = (res.headers.get("content-type") ?? "").toLowerCase();
    const declared = Number(res.headers.get("content-length") ?? "0");
    if (declared > maxBytes) {
      void res.body?.cancel().catch(() => undefined);
      throw new SafeFetchError("too_large", "The page is larger than the import limit.", current);
    }
    const bytes = await readCapped(res.body as ReadableStream<Uint8Array> | null, maxBytes, current);
    const isHtml =
      options.expect === "json"
        ? /\bapplication\/json\b/.test(contentType)
        : contentType === "" || /\b(text\/html|application\/xhtml\+xml)\b/.test(contentType);
    if (!isHtml && res.status < 400) {
      throw new SafeFetchError("not_html", "The address is not a web page (wrong content type).", current);
    }
    return {
      chain,
      finalUrl: current,
      status: res.status,
      contentType,
      html: decodeHtml(bytes, contentType),
      bytes: bytes.byteLength,
    };
  }
}

async function readCapped(body: ReadableStream<Uint8Array> | null, maxBytes: number, url: string): Promise<Uint8Array> {
  if (!body) return new Uint8Array();
  const reader = body.getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new SafeFetchError("too_large", "The page is larger than the import limit.", url);
      }
      parts.push(value);
    }
  } catch (err) {
    if (err instanceof SafeFetchError) throw err;
    throw toFetchError(err, url);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.byteLength;
  }
  return out;
}

/** Decodes with the declared charset (header, then <meta>), defaulting to UTF-8; old sites often use windows-1252. */
export function decodeHtml(bytes: Uint8Array, contentType: string): string {
  const fromHeader = contentType.match(/charset=["']?([\w-]+)/i)?.[1];
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 4096));
  const fromMeta =
    head.match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1] ??
    head.match(/<meta[^>]+content=["'][^"']*charset=([\w-]+)/i)?.[1];
  for (const label of [fromHeader, fromMeta, "utf-8"]) {
    if (!label) continue;
    try {
      return new TextDecoder(label.toLowerCase()).decode(bytes);
    } catch {
      // unknown label: try the next one
    }
  }
  return new TextDecoder().decode(bytes);
}

function toFetchError(err: unknown, url: string): SafeFetchError {
  const e = err as { name?: string; code?: string; cause?: { code?: string; name?: string } };
  const code = e.code ?? e.cause?.code;
  if (code === "EBLOCKEDADDRESS")
    return new SafeFetchError("blocked_address", "That address points to a private or internal network.", url);
  if (
    e.name === "TimeoutError" ||
    e.name === "AbortError" ||
    e.cause?.name === "TimeoutError" ||
    code === "UND_ERR_CONNECT_TIMEOUT" ||
    code === "UND_ERR_HEADERS_TIMEOUT" ||
    code === "UND_ERR_BODY_TIMEOUT"
  ) {
    return new SafeFetchError("timeout", "The source took too long to respond.", url);
  }
  if (code === "ENOTFOUND" || code === "EAI_AGAIN")
    return new SafeFetchError("network", "The site's address could not be found.", url);
  return new SafeFetchError("network", "Could not connect to the source.", url);
}
