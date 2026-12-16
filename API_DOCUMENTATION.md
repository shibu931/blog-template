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

## Server Actions

All actions are created with `defineAction` and return `{ ok: true, data } | { ok: false, error }` (error shape above). Actions that end in a redirect do not return. Access: **public**, **auth** (any signed-in user), or the listed permissions. Services apply further rules (rank, ownership, state).

### `@/modules/auth/actions`

| Action | Access | Input | Result |
|---|---|---|---|
| `signUpAction` | public · 10/h per IP (+5 sign-ups/h per IP in service) | `{ name, username, email, password, website (honeypot, empty), next? }` | sets session cookie → redirect to `next` (same-site) or `/account` |
| `signInAction` | public · 30/5 min per IP + lockout | `{ identifier (email or username), password, next? }` | sets session cookie → redirect |
| `signOutAction` | public | — | revokes session, clears cookie → redirect `/` |
| `changePasswordAction` | auth · 10/h per user | `{ currentPassword, newPassword }` | `{ changed: true }`; other sessions revoked |
| `resetPasswordAction` | public · 10/15 min per IP | `{ token, newPassword }` | redirect `/sign-in?reset=1`; all sessions revoked |
| `revokeSessionAction` | auth | `{ sessionId }` | `{ revoked: true }` (own sessions only; current session → sign-out redirect) |
| `signOutOtherSessionsAction` | auth | — | `{ revoked: number }` |

### `@/modules/users/actions`

| Action | Access | Input | Result |
|---|---|---|---|
| `updateProfileAction` | auth | `{ name }` | `{ name }` |
| `changeUserRoleAction` | `user.manage` | `{ userId, roleKey }` | `{ id, roleKey }` — actor must outrank target and be able to grant the role; last Super Admin protected |
| `suspendUserAction` | `user.suspend` | `{ userId, reason, until? }` | `{ id, status }` — revokes all sessions |
| `unsuspendUserAction` | `user.suspend` | `{ userId }` | `{ id, status }` |
| `issuePasswordResetLinkAction` | `user.manage` · 20/h | `{ userId }` | `{ url, expiresAt }` — show once, hand over out of band |
| `revokeUserSessionsAction` | `user.manage` | `{ userId }` | `{ revoked: number }` |

### `@/modules/notifications/actions`

| Action | Access | Input | Result |
|---|---|---|---|
| `markNotificationsReadAction` | auth | `{ ids?: ObjectId[] (1–100) }` — omitted = all | `{ updated: number }` (only the caller's own notifications) |

### `@/modules/settings/actions`

| Action | Access | Input | Result |
|---|---|---|---|
| `updateAuthSettingsAction` | `settings.site` | `{ registrationOpen: boolean }` | the saved value; audited as `settings.updated` |

## Pages (auth)

| Path | Notes |
|---|---|
| `/sign-in`, `/sign-up` | Redirect to `/account` when already signed in. `?next=` honoured for same-site paths. Sign-up hidden when registration is closed. |
| `/reset-password?token=…` | Validates the token before showing the form. `Referrer-Policy: no-referrer`. |
| `/account`, `/account/security` | Profile; password change and session management. Proxy redirects to sign-in without a cookie; the layout and pages re-check the session. Strict nonce CSP. Shows a Dashboard link to holders of `dashboard.access`. |

## Pages (dashboard)

All under `/admin`: rendered per request, strict nonce CSP, `noindex`. Without a session → `/sign-in`; without `dashboard.access` → "No dashboard access"; without the page's permission → 404. Tables keep their state in the URL (`q`, filters, `sort`, `dir`, `after`/`before` cursors, `from`/`to` UTC days), so views can be bookmarked and shared.

| Path | Permission | Notes |
|---|---|---|
| `/admin` | `dashboard.access` | Overview. With `user.read`: users, new users vs previous period, active sessions, sign-ups per day. With `audit.read`: audit events. With `analytics.site`: traffic card (empty until analytics, Phase 9). Range `?from=&to=` (max 366 days). |
| `/admin/users` | `user.read` | Search (`q`: email/username prefix, name contains), `role`, `status`; sort `createdAt` / `name` / `username`. |
| `/admin/users/[id]` | `user.read` | Details; role, suspension, reset link and session actions when the viewer outranks the user and holds `user.manage` / `user.suspend`; recent audit entries with `audit.read`. |
| `/admin/audit-log` | `audit.read` | Filters: `action`, `actor`, `targetType` + `targetId`, date range. Newest first. |
| `/admin/settings` | `settings.site` | Registration on/off. |
| `/admin/notifications` | `dashboard.access` | Own notifications; `?filter=unread`. |

## Background jobs (internal)

Not HTTP, but part of the platform's contract. Defined in [src/server/jobs](src/server/jobs).

| Job | Payload | Phase |
|---|---|---|
| *(none registered yet)* | | |

Jobs are at-least-once: handlers must be idempotent. Failed jobs retry with exponential backoff (30 s → 1 h cap) up to `maxAttempts` (default 5), then become `dead`. Finished jobs are kept 7 days.
