/**
 * In-memory stand-ins for `next/headers` so Server Actions and the auth DAL can run in
 * Vitest. Use in a test file:
 *
 *   vi.mock("next/headers", () => import("../support/next-request"));
 *   vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, updateTag: () => {} }));
 *
 * and drive it with `request.reset()`, `request.setHeader()`, `request.jar`.
 */
interface CookieOptions {
  maxAge?: number;
  [key: string]: unknown;
}

const jar = new Map<string, { value: string; options: CookieOptions }>();
let headerBag = new Headers();

export const request = {
  jar,
  reset(ip = "203.0.113.7"): void {
    jar.clear();
    headerBag = new Headers({ "x-forwarded-for": ip, "user-agent": "Mozilla/5.0 (Windows NT 10.0) Chrome/130.0" });
  },
  setHeader(name: string, value: string): void {
    headerBag.set(name, value);
  },
  cookie(name: string): string | undefined {
    return jar.get(name)?.value;
  },
};
request.reset();

export async function cookies() {
  return {
    get(name: string) {
      const entry = jar.get(name);
      return entry ? { name, value: entry.value } : undefined;
    },
    getAll() {
      return [...jar.entries()].map(([name, e]) => ({ name, value: e.value }));
    },
    has(name: string) {
      return jar.has(name);
    },
    set(name: string, value: string, options: CookieOptions = {}) {
      if (options.maxAge === 0 || value === "") jar.delete(name);
      else jar.set(name, { value, options });
    },
    delete(name: string) {
      jar.delete(name);
    },
  };
}

export async function headers() {
  return headerBag;
}

export async function draftMode() {
  return { isEnabled: false, enable() {}, disable() {} };
}
