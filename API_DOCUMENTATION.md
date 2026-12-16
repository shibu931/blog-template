# API Documentation

Most application functionality is exposed through **Server Actions** (dashboard and account mutations) and **React Server Components** (reads), not HTTP endpoints. This file documents the HTTP route handlers, and from Phase 2 the Server Action conventions. See [ARCHITECTURE.md §10](ARCHITECTURE.md#10-api--server-actions-strategy) for which mechanism is used where.

## Conventions

- JSON responses. Errors use one shape:
  ```json
  { "error": { "code": "VALIDATION", "message": "Invalid input.", "fieldErrors": { "title": ["Too short"] } } }
  ```
  `code` is one of `VALIDATION` (400), `UNAUTHENTICATED` (401), `FORBIDDEN` (403), `NOT_FOUND` (404), `CONFLICT` (409), `PAYLOAD_TOO_LARGE` (413), `UNPROCESSABLE` (422), `RATE_LIMITED` (429, with `Retry-After`), `INTERNAL` (500, generic message).
- Error and non-public responses send `Cache-Control: no-store`.
- Server Actions return the same error object inside `{ ok: false, error }`, or `{ ok: true, data }` on success.

## Endpoints

### `GET /api/health`

Public liveness/readiness probe. Pings both databases.

| Status | Body |
|---|---|
| 200 | `{ "status": "ok", "checks": { "content": "ok", "analytics": "ok" } }` |
| 503 | `{ "status": "degraded", "checks": { "content": "fail", "analytics": "ok" } }` |

### `GET | POST /api/cron/tick`

Drains due background jobs for up to ~45 s and returns a summary.

- Auth: `Authorization: Bearer <CRON_SECRET>` (Vercel Cron sends this automatically). Missing or wrong → 401 `UNAUTHENTICATED`.
- Callers: Vercel Cron (daily, `vercel.json`) and an optional external pinger.
- Response 200:
  ```json
  { "processed": 3, "done": 2, "retried": 1, "dead": 0, "budgetExhausted": false }
  ```

## Background jobs (internal)

Not HTTP, but part of the platform's contract. Defined in [src/server/jobs](src/server/jobs).

| Job | Payload | Phase |
|---|---|---|
| *(none registered yet)* | | |

Jobs are at-least-once: handlers must be idempotent. Failed jobs retry with exponential backoff (30 s → 1 h cap) up to `maxAttempts` (default 5), then become `dead`. Finished jobs are kept 7 days.
