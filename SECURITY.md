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

### Known limitations (tracked)

- **Public-page CSP allows `'unsafe-inline'` scripts**, because nonces force dynamic rendering of cached pages. Mitigation: public pages never render unsanitized HTML (Phase 5/7). `/admin` and `/account` get a strict nonce CSP in Phase 3.
- **No email verification / OTP** by product decision (ARCHITECTURE.md §16.2). Consequences: email addresses are unverified; there is no email-based password reset (admin-issued single-use reset links instead); sign-up abuse is limited by rate limits and bot checks, not email confirmation.

## Rules for contributors

1. Every Server Action goes through `defineAction` (Phase 2) — never write a bare `'use server'` mutation.
2. Parse every external input with Zod into primitives before it reaches a query. Never pass request objects, or user-controlled keys, into Mongoose filters, projections or sort.
3. Never return Mongoose documents to the client; map to a DTO for the audience.
4. Never log request bodies, tokens or passwords; add new sensitive field names to the logger's redact list.
5. Never render user HTML except through the sanitizer (Phase 5).
6. Outbound HTTP to user-supplied URLs must go through the SSRF-safe fetch helper (Phase 8/11).
