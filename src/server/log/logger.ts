import "server-only";
import pino, { type Logger } from "pino";

/**
 * Structured JSON logger (stdout → Vercel log drain).
 *
 * - No pino transports: they spawn worker threads, which do not survive bundling or
 *   serverless suspension. Pretty-print locally with `npm run dev | npx pino-pretty` if wanted.
 * - Level comes straight from process.env (not env()) so logging works even while
 *   reporting an invalid environment.
 * - Secrets are redacted by path. Add new sensitive field names here, not at call sites.
 */
const REDACT_PATHS = [
  "password",
  "*.password",
  "newPassword",
  "*.newPassword",
  "passwordHash",
  "*.passwordHash",
  "token",
  "*.token",
  "tokenHash",
  "*.tokenHash",
  "authorization",
  "*.authorization",
  "headers.authorization",
  "headers.cookie",
  "cookie",
  "*.cookie",
  "secret",
  "*.secret",
];

function createRootLogger(): Logger {
  const isTest = process.env.NODE_ENV === "test" || process.env.VITEST === "true";
  return pino({
    level: isTest ? "silent" : (process.env.LOG_LEVEL ?? "info"),
    base: { app: "blog-cms" },
    redact: { paths: REDACT_PATHS, censor: "[redacted]" },
    timestamp: pino.stdTimeFunctions.isoTime,
    formatters: { level: (label) => ({ level: label }) },
  });
}

const g = globalThis as unknown as { __logger?: Logger };

export const logger: Logger = g.__logger ?? (g.__logger = createRootLogger());

/** Child logger bound to a request id (and optional extra context). */
export function requestLogger(requestId: string, bindings: Record<string, unknown> = {}): Logger {
  return logger.child({ requestId, ...bindings });
}
