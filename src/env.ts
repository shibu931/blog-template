import "server-only";
import { z } from "zod";

/**
 * Server environment, validated once and cached.
 *
 * Validation is lazy (first call to `env()`), so `next build` can analyse modules
 * without secrets present. `instrumentation.ts` calls `env()` at server start, so a
 * misconfigured deployment fails immediately instead of on the first request.
 *
 * Never import this from client components (`server-only` enforces it). Public,
 * non-secret values must use the NEXT_PUBLIC_ prefix and live in `src/lib/public-env.ts`.
 */
const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),

  /** Canonical public origin of the site, e.g. https://example.com (no trailing slash). */
  APP_URL: z.url().transform((u) => u.replace(/\/+$/, "")),

  /** Content database (users, posts, settings, jobs, …). Atlas SRV string. */
  MONGODB_URI: z.string().min(1).startsWith("mongodb"),
  MONGODB_DB: z.string().min(1).default("blog"),

  /**
   * Analytics database. Defaults to the content cluster with a separate database name,
   * so analytics can later move to its own cluster by changing only this variable.
   */
  ANALYTICS_MONGODB_URI: z.string().startsWith("mongodb").optional(),
  ANALYTICS_MONGODB_DB: z.string().min(1).default("blog_analytics"),

  /** Max connections per serverless instance. Keep small on Atlas shared tiers. */
  MONGODB_MAX_POOL_SIZE: z.coerce.number().int().min(1).max(100).default(5),

  /** Bearer secret for /api/cron/* (Vercel Cron sends `Authorization: Bearer <CRON_SECRET>`). */
  CRON_SECRET: z.string().min(32, "CRON_SECRET must be at least 32 characters"),

  /**
   * Key for HMAC-ing identifiers we must not store in clear (IP addresses, login
   * identifiers in loginAttempts). Rotating it only resets lockout/rate-limit history.
   */
  AUTH_SECRET: z.string().min(32, "AUTH_SECRET must be at least 32 characters"),

  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),

  RATE_LIMIT_STORE: z.enum(["mongo", "memory"]).default("mongo"),

  /**
   * `local` is for development only (Vercel's filesystem is read-only). `mongo` keeps
   * objects in the content database: it works anywhere the app runs (no extra service) and
   * suits blog-sized libraries; an S3/R2 driver can be added behind the same interface.
   */
  STORAGE_DRIVER: z.enum(["local", "mongo"]).default("local"),
  STORAGE_LOCAL_DIR: z.string().default(".storage"),

  /** Only the console adapter exists in Phase 1; real providers arrive with notifications. */
  EMAIL_DRIVER: z.enum(["console"]).default("console"),
  EMAIL_FROM: z.string().default("Blog <no-reply@localhost>"),
});

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

export function env(): Env {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join(".") || "(root)"}: ${i.message}`).join("\n");
    // Names only — never echo values, they may be secrets.
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  cached = parsed.data;
  return cached;
}

/** Test helper: forget the cached env so tests can change process.env. */
export function resetEnvCacheForTests(): void {
  cached = undefined;
}
