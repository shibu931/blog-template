import { z } from "zod";

/**
 * Application error hierarchy.
 *
 * Services throw these; adapters (Server Actions, route handlers, jobs) translate
 * them with `toActionError` / `toHttpResponse`. Anything that is not an AppError is
 * treated as an internal error: it is logged, and the caller sees a generic message.
 * Internal details (stack, DB errors, ids) never reach the client.
 */
export type ErrorCode =
  | "VALIDATION"
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "RATE_LIMITED"
  | "PAYLOAD_TOO_LARGE"
  | "UNPROCESSABLE"
  | "INTERNAL";

const HTTP_STATUS: Record<ErrorCode, number> = {
  VALIDATION: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  PAYLOAD_TOO_LARGE: 413,
  UNPROCESSABLE: 422,
  RATE_LIMITED: 429,
  INTERNAL: 500,
};

export type FieldErrors = Record<string, string[]>;

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly fieldErrors?: FieldErrors;
  /** Seconds until retry is allowed (RATE_LIMITED only). */
  readonly retryAfter?: number;

  constructor(
    code: ErrorCode,
    message: string,
    options: { fieldErrors?: FieldErrors; retryAfter?: number; cause?: unknown } = {},
  ) {
    super(message, { cause: options.cause });
    this.name = "AppError";
    this.code = code;
    this.fieldErrors = options.fieldErrors;
    this.retryAfter = options.retryAfter;
  }

  get status(): number {
    return HTTP_STATUS[this.code];
  }
}

export const errors = {
  validation: (message = "Invalid input.", fieldErrors?: FieldErrors) =>
    new AppError("VALIDATION", message, { fieldErrors }),
  unauthenticated: (message = "You need to sign in.") => new AppError("UNAUTHENTICATED", message),
  forbidden: (message = "You do not have permission to do that.") => new AppError("FORBIDDEN", message),
  notFound: (message = "Not found.") => new AppError("NOT_FOUND", message),
  conflict: (message = "This was changed by someone else. Reload and try again.") => new AppError("CONFLICT", message),
  rateLimited: (retryAfter: number, message = "Too many requests. Try again later.") =>
    new AppError("RATE_LIMITED", message, { retryAfter }),
  payloadTooLarge: (message = "Payload too large.") => new AppError("PAYLOAD_TOO_LARGE", message),
  unprocessable: (message: string) => new AppError("UNPROCESSABLE", message),
} as const;

export function isAppError(e: unknown): e is AppError {
  return e instanceof AppError;
}

/** Convert a ZodError into field errors keyed by dotted path. */
export function zodFieldErrors(error: z.ZodError): FieldErrors {
  const out: FieldErrors = {};
  for (const issue of error.issues) {
    const key = issue.path.length ? issue.path.join(".") : "_form";
    (out[key] ??= []).push(issue.message);
  }
  return out;
}

/** Serializable result returned by every Server Action. */
export type ActionResult<T> =
  { ok: true; data: T } | { ok: false; error: { code: ErrorCode; message: string; fieldErrors?: FieldErrors } };

export type ActionError = Extract<ActionResult<never>, { ok: false }>["error"];

/**
 * Map any thrown value to a client-safe error. The caller is responsible for logging
 * non-AppErrors (see `isExpectedError`).
 */
export function toActionError(e: unknown): ActionError {
  if (isAppError(e)) {
    return { code: e.code, message: e.message, fieldErrors: e.fieldErrors };
  }
  if (e instanceof z.ZodError) {
    return { code: "VALIDATION", message: "Invalid input.", fieldErrors: zodFieldErrors(e) };
  }
  return { code: "INTERNAL", message: "Something went wrong. Please try again." };
}

/** Expected errors are part of normal operation and are not logged as failures. */
export function isExpectedError(e: unknown): boolean {
  return (isAppError(e) && e.code !== "INTERNAL") || e instanceof z.ZodError;
}

/** JSON error response for route handlers. */
export function toHttpResponse(e: unknown): Response {
  const err = toActionError(e);
  const status = isAppError(e) ? e.status : e instanceof z.ZodError ? 400 : 500;
  const headers: Record<string, string> = { "cache-control": "no-store" };
  if (isAppError(e) && e.retryAfter !== undefined) headers["retry-after"] = String(e.retryAfter);
  return Response.json({ error: err }, { status, headers });
}
