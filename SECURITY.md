# Security

Living document: each phase adds its controls and tests. Threat model and design rationale: [ARCHITECTURE.md §12](ARCHITECTURE.md#12-security-considerations).

## Reporting

Report vulnerabilities privately to the project owner. Do not open public issues for security problems.

## Implemented controls

### Phase 1 — Foundation

| Area | Control | Where | Tested |
|---|---|---|---|
| Secrets | All configuration via Zod-validated environment; invalid config fails at boot; error messages list variable **names only**. No secrets in `NEXT_PUBLIC_*`. | `src/env.ts`, `src/instrumentation.ts` | `tests/unit/env.test.ts` |
| Server-only code | Server modules import `server-only`, so a client component importing them fails the build. | `src/server/**` | build |
| Error disclosure | Services throw typed `AppError`s; anything else becomes a generic `INTERNAL` message. DB errors, stacks and ids never reach clients. | `src/server/errors` | `tests/unit/errors.test.ts` |
| Logging | Structured JSON logs; passwords, tokens, hashes, cookies and authorization headers are redacted by path. Emails are masked in email logs. | `src/server/log/logger.ts` | — |
| Cron endpoint | Bearer `CRON_SECRET` (≥ 32 chars) compared in constant time; unauthenticated calls → 401. | `src/app/api/cron/tick/route.ts`, `src/server/http` | `tests/integration/cron-route.test.ts`, e2e |
| CSRF (route handlers) | `isSameOrigin()` Origin check helper for cookie-authenticated mutating route handlers (Server Actions have Next's built-in check). | `src/server/http` | `tests/unit/http.test.ts` |
| Rate limiting | Fixed-window limiter backed by MongoDB (correct across serverless instances), TTL-expired windows. | `src/server/rate-limit` | `tests/integration/rate-limit.test.ts` |
| Storage paths | Object keys validated against a strict pattern; local driver refuses keys that escape its root; local driver refused on Vercel. | `src/server/storage` | `tests/unit/storage.test.ts` |
| Health endpoint | Reports only coarse ok/fail per database; `no-store`. | `src/app/api/health/route.ts` | e2e |
| HTTP headers | CSP (baseline), HSTS (2 years, preload), `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN` + `frame-ancestors 'self'`, strict Referrer-Policy, restrictive Permissions-Policy, no `X-Powered-By`. | `next.config.ts` | e2e |
| Database | `strictQuery` on; indexes managed explicitly in production. | `src/server/db` | `tests/integration/db.test.ts` |

### Phase 2 — Authentication & RBAC

| Area | Control | Where | Tested |
|---|---|---|---|
| Passwords | Argon2id (19 MiB, t=2, p=1), 10–128 chars, not containing username/email local part, not trivially repetitive; transparent rehash when parameters change. | `src/server/crypto/password.ts`, `src/modules/users/schemas.ts` | unit + integration |
| Sessions | 256-bit random tokens; only SHA-256 stored; HttpOnly, SameSite=Lax, Secure + `__Host-` prefix over HTTPS; 30-day sliding expiry; TTL cleanup; per-device list with revoke and "sign out everywhere else". | `src/modules/sessions`, `src/modules/auth/cookie.ts` | integration + e2e |
| Revocation | Sign-out deletes the server session. Password change revokes other sessions; password reset and suspension revoke all. Role changes apply on the next request. | `src/modules/auth/service.ts`, `src/modules/users/service.ts` | integration + e2e |
| Brute force | Per-identifier (8 failures) and per-IP (40) lockout in a 15-minute window, counted for unknown identifiers too (no enumeration via lockout); action-level rate limits on sign-in/up/reset; constant-time dummy hash for unknown users; uniform error message. | `src/modules/auth/service.ts` | integration |
| Login monitoring | `loginAttempts` (30-day TTL) with HMAC-ed identifiers/IPs; lockout triggers a warning log. Admin alerting arrives with notifications (Phase 8). | `src/modules/auth/model.ts` | integration |
| Sign-up abuse | Registration toggle (`auth.registrationOpen`), 5 sign-ups/IP/hour, honeypot field, role forced to Registered User server-side. | `src/modules/auth/service.ts` | integration + e2e |
| Password reset (no email) | Admin-issued (rank-checked) or CLI-issued single-use links, 30 min, hashed at rest; earlier links invalidated; atomic consume (one concurrent use); page sends no Referer. | `issuePasswordResetLink`, `/reset-password` | integration |
| Authorization | Permission catalog in code; roles in DB; `requirePermission`/`defineAction` gates; rank rules (manage only strictly lower ranks; cannot grant roles you do not fully hold); Super-Admin-only permissions; last active Super Admin cannot be demoted or suspended; missing role → no permissions. | `src/modules/rbac`, `src/modules/users/service.ts` | role × permission matrix + integration |
| Server Actions | Every action defined with `defineAction` (explicit access, Zod input, rate limit, error masking); enforced by a test that scans all `actions.ts` files. | `src/server/actions/define-action.ts` | integration |
| Open redirects | `next` parameters accepted only as same-site paths. | `src/lib/safe-redirect.ts` | unit + integration |
| Audit | Sign-up/in, password change/reset, reset-link issue, session revocation, role change, suspension, settings changes — written in the same transaction as the change where applicable. | `src/modules/audit` | integration |
| Proxy | `/admin`, `/account`: optimistic redirect without cookie + cookie max-age refresh. Never used for authorization. | `src/proxy.ts` | e2e |

### Phase 3 — Admin dashboard shell

| Area | Control | Where | Tested |
|---|---|---|---|
| CSP (signed-in areas) | `/admin` and `/account` get a per-request 128-bit nonce: `script-src 'self' 'nonce-…' 'strict-dynamic'` (no `'unsafe-inline'`/`'unsafe-eval'` in production), `frame-ancestors 'none'`. The policy is passed on the request so Next stamps its scripts, and on the response. The baseline policy is not also sent there (two CSP headers would both apply). Both areas render per request (no prerendered shell could carry the nonce). | `src/proxy.ts`, `src/lib/csp.ts`, `next.config.ts`, `instant = false` layouts | unit + e2e (nonce on every script, fresh per request, no violations, single header) |
| Dashboard access | `dashboard.access` permission (Super Admin, Admin, Moderator, Author). Every admin page calls `requireAdminPage(...permissions)` itself; the layout check only shapes the UI. Missing page permission → 404 (existence not disclosed). | `src/app/admin/_lib/guard.ts` | unit (nav per role) + e2e |
| Admin read models | Query functions check permissions themselves (`user.read`, `audit.read`), so a page cannot forget. URL state is parsed with lenient Zod schemas; search text is regex-escaped; cursors are validated (field-bound, typed, ObjectId) and fall back to page 1 when tampered. | `src/modules/{users,audit}/queries.ts`, `src/lib/search-params.ts`, `src/server/db/pagination.ts` | integration |
| Notifications | Only created by server code (no action lets a user notify someone). Mark-read touches only the caller's own notifications. Links are kept only when they are same-site paths. | `src/modules/notifications` | integration |
| Data exposure | Admin tables use DTOs (no password hashes); reset links are shown once and never stored in plain text. | `toUserDTO`, user detail page | integration |

### Known limitations (tracked)

- **Public-page CSP allows `'unsafe-inline'` scripts**, because nonces force dynamic rendering of cached pages. Mitigation: public pages never render unsanitized HTML (Phase 5/7). `/admin` and `/account` have the strict nonce CSP (Phase 3).
- **Styles allow `'unsafe-inline'` everywhere**: Radix/shadcn set inline `style` attributes and sonner injects a `<style>` element; a nonce cannot cover style attributes. Scripts are what the nonce protects; style injection is far less dangerous.
- **Client IP comes from `x-forwarded-for`** (first entry), as Vercel's edge sets it. Per-IP rate limits, lockouts and IP hashes rely on it. Self-hosting requires a reverse proxy that overwrites (not appends to) this header; without one, clients can forge it to evade per-IP limits. Per-identifier lockout still applies.
- **Sign-up reveals whether an email/username is taken** (unavoidable without email verification); mitigated by per-IP sign-up rate limits.
- **Role permission changes take up to 30 s** to reach other server instances (in-process role cache).
- **No email verification / OTP** by product decision (ARCHITECTURE.md §16.2). Consequences: email addresses are unverified; there is no email-based password reset (admin-issued single-use reset links instead); sign-up abuse is limited by rate limits and bot checks, not email confirmation.

## Rules for contributors

1. Every Server Action goes through `defineAction` (Phase 2) — never write a bare `'use server'` mutation.
2. Parse every external input with Zod into primitives before it reaches a query. Never pass request objects, or user-controlled keys, into Mongoose filters, projections or sort.
3. Never return Mongoose documents to the client; map to a DTO for the audience.
4. Never log request bodies, tokens or passwords; add new sensitive field names to the logger's redact list.
5. Never render user HTML except through the sanitizer (Phase 5).
6. Outbound HTTP to user-supplied URLs must go through the SSRF-safe fetch helper (Phase 8/11).
