# Development Progress

## Current phase
**Phase 2 — Authentication & RBAC: complete (2026-12-16).** Next: Phase 3 — Admin dashboard shell (awaiting go-ahead).

## Completed

| Date | Phase | Item |
|---|---|---|
| 2026-12-16 | 0 | Repository inspected (empty, no git; Node 24.14 / npm 11.12) |
| 2026-12-16 | 0 | Architecture, database design, roadmap ([ARCHITECTURE.md](ARCHITECTURE.md), [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md)) |
| 2026-12-16 | 0 | Decisions D1–D7 confirmed and their impact documented (ARCHITECTURE.md §16) |
| 2026-12-16 | 1 | Git repo; Next.js 16.5.2 (App Router, Cache Components, Turbopack), React 19.3, TS strict (+ `noUncheckedIndexedAccess`) |
| 2026-12-16 | 1 | Tailwind CSS 4.3 + shadcn/ui (Radix base, Nova preset, Lucide, Geist) |
| 2026-12-16 | 1 | ESLint incl. module-boundary rules; Prettier (+ Tailwind class sorting) |
| 2026-12-16 | 1 | Zod-validated env, validated at boot via `instrumentation.ts` (skipped at build) |
| 2026-12-16 | 1 | MongoDB: lazy content + analytics connections, `attachDatabasePool` on Vercel, `defineModel`, `withTransaction`, index sync script |
| 2026-12-16 | 1 | pino logger with redaction; `AppError` hierarchy, action/HTTP error mapping |
| 2026-12-16 | 1 | Mongo-backed job queue (dedupe, leases, retries/backoff, dead-lettering) + `/api/cron/tick` + daily Vercel Cron |
| 2026-12-16 | 1 | Rate limiter (Mongo + memory stores); storage adapter (local dev driver); email adapter (console driver) |
| 2026-12-16 | 1 | Security headers + baseline CSP; `/api/health` |
| 2026-12-16 | 1 | Vitest (in-memory replica set, per-worker DBs) + Playwright (production build) |
| 2026-12-16 | 1 | SETUP.md, SECURITY.md, API_DOCUMENTATION.md, README.md |
| 2026-12-16 | 1 | Committed as `9b3622c` |
| 2026-12-16 | 2 | Permission catalog (47 permissions), 5 system roles with ranks, grant/rank rules, cached role resolution |
| 2026-12-16 | 2 | Users (Argon2id passwords, profile, role change, suspension incl. timed, last-Super-Admin guard) |
| 2026-12-16 | 2 | Sessions module (hashed tokens, sliding expiry, list/revoke, revoke-all) |
| 2026-12-16 | 2 | Auth: sign-up (registration toggle, honeypot, rate limits), sign-in (email or username, lockout, timing-safe), sign-out, change password, admin/CLI-issued reset links |
| 2026-12-16 | 2 | Auth DAL (`getAuth`, `requireAuth`, `requirePermission`), `defineAction` wrapper, `proxy.ts` |
| 2026-12-16 | 2 | Audit log module; typed settings module (`auth.registrationOpen`) |
| 2026-12-16 | 2 | UI: /sign-in, /sign-up, /reset-password, /account (profile), /account/security (password, sessions); shared RHF+Zod form hook |
| 2026-12-16 | 2 | Scripts: seed, create-super-admin, user:reset-password |

## Files created / modified in Phase 2

- Modules: `src/modules/{rbac,users,sessions,auth,audit,settings}/**`
- Server: `src/server/actions/define-action.ts`, `src/server/crypto/{password,tokens}.ts`, `src/server/http/client-info.ts`, `src/server/db/all-models.ts`, `src/server/rate-limit/index.ts` (test reset helper)
- App: `src/proxy.ts`, `src/app/(auth)/{layout,sign-in/page,sign-up/page,reset-password/page}.tsx`, `src/app/account/{layout,page,security/page}.tsx`, `src/app/layout.tsx` (Toaster)
- UI: `src/components/shared/{auth-card,skeleton}.tsx`, `src/components/shared/forms/*`, shadcn `input, label, card, field, alert, badge, separator, table, sonner`
- Lib: `src/lib/safe-redirect.ts`; env: `AUTH_SECRET`
- Scripts: `scripts/{seed,create-super-admin,reset-password}.ts`, `scripts/lib/cli.ts`
- Tests: `tests/unit/{rbac,auth-utils}.test.ts`, `tests/integration/{users,auth,actions,settings}.test.ts`, `tests/e2e/{auth.spec.ts,start-server.ts}`, `tests/support/{factories,next-request}.ts`
- Config: `eslint.config.mjs` (module entries), `playwright.config.ts` (in-memory DB), `.gitattributes`, `package.json` scripts
- Docs: all

## Files created / modified in Phase 1

- Config: `package.json`, `tsconfig.json`, `next.config.ts`, `eslint.config.mjs`, `.prettierrc.json`, `.prettierignore`, `.gitignore`, `.env.example`, `vercel.json`, `components.json`, `vitest.config.mts`, `playwright.config.ts`
- App: `src/app/layout.tsx`, `src/app/page.tsx` (temporary until Phase 7), `src/app/globals.css` (shadcn), `src/app/api/health/route.ts`, `src/app/api/cron/tick/route.ts`, `src/instrumentation.ts`, `src/env.ts`
- Server: `src/server/db/{connections,model,transaction,all-models}.ts`, `src/server/log/logger.ts`, `src/server/errors/index.ts`, `src/server/http/index.ts`, `src/server/jobs/{model,registry,queue,handlers}.ts`, `src/server/rate-limit/index.ts`, `src/server/storage/index.ts`, `src/server/email/index.ts`
- UI: `src/components/ui/button.tsx`, `src/lib/utils.ts` (shadcn)
- Scripts: `scripts/db-sync-indexes.ts`
- Tests: `tests/support/*`, `tests/unit/{env,errors,http,storage}.test.ts`, `tests/integration/{db,jobs,rate-limit,cron-route}.test.ts`, `tests/e2e/smoke.spec.ts`
- Docs: all `*.md`

## Tests completed

| Suite (Phase 2) | Result |
|---|---|
| `npm run typecheck`, `npm run lint` | ✔ |
| `npm test` — 14 files, **174 tests** (adds: role × permission matrix, rank/grant rules, password/token/IP utils, schemas, users service, auth service incl. lockout/sessions/reset/concurrency, Server Actions incl. "every action is wrapped", settings) | ✔ |
| `npm run test:e2e` — **10 tests** against a production build with an in-memory replica set (redirect when anonymous, sign-up → profile → sign-out → sign-in, inline validation, generic bad-credentials error, duplicate username, password change signs out other device) | ✔ |
| CLI scripts against an in-memory DB (seed, index sync, create-super-admin incl. refusal, reset link incl. unknown user) | ✔ (manual) |

Spec scenarios covered so far: **2** (moderator cannot access Super Admin settings — permission matrix), **8** (unauthorized requests fail — actions + cron route). Scenario 1 is covered at the permission level; post-level ownership tests come with posts in Phase 4.

| Suite (Phase 1) | Result |
|---|---|
| `npm run typecheck` | ✔ |
| `npm run lint` | ✔ (boundary rule verified to fire on a probe file) |
| `npm test` — 8 files, 48 tests (env, errors, http helpers, storage, DB connections + transactions, job queue incl. concurrency/lease recovery/retries, rate limiting on both stores, cron route auth) | ✔ |
| `npm run build` (no env vars present) | ✔ |
| `npm run test:e2e` — 4 smoke tests (home + headers, cron 401, health degraded without DB, 404) | ✔ |

## Pending tasks — Phase 3 (Admin dashboard shell)

- [ ] /admin layout: collapsible sidebar (permission-filtered), topbar, breadcrumbs, profile menu, command palette
- [ ] Strict nonce CSP for /admin and /account via proxy.ts
- [ ] Shared DataTable (server pagination/sort/filter, cursor-based), DateRangePicker, StatCard, chart wrappers, empty/skeleton/error states
- [ ] Overview page bound to real data (content counts arrive with Phase 4; analytics tiles show empty states until Phase 9)
- [ ] Notifications bell backed by the notifications collection
- [ ] Minimal users list + user detail (role change, suspend, reset link, revoke sessions) using the Phase 2 actions
- [ ] Settings page for `auth.registrationOpen`

## Known bugs / limitations

- **Intermittent Vitest start-up failure (dev only):** twice, the first `vitest run` right after `prettier --write` reformatted many files failed every suite with "Vitest failed to find the current suite" from `tests/support/setup-env.ts`; an immediate rerun passed and it could not be reproduced by touching files. No production impact. If it appears in CI, investigate Vite transform caching on Windows.
- None open.
- By design (tracked in SECURITY.md): public-page CSP allows inline scripts; no email verification/OTP.
- Not yet configured by the owner: Atlas connection string in `.env.local` / Vercel, external cron pinger.

## Architectural decisions log

| # | Decision | Status |
|---|---|---|
| A1 | Modular monolith; background work via Mongo job queue drained by cron route + `after()` (no worker process on Vercel Hobby) | Implemented (queue) |
| A2 | Separate analytics DB connection | Implemented |
| A3 | Content stored as ProseMirror JSON, rendered via RSC renderer | Planned (Phase 5) |
| A4 | Working copy vs `live` snapshot on posts; scheduled posts visible by query-time `live.publishedAt ≤ now` | Planned (Phase 4) |
| A5 | Rollups with replace semantics + HLL uniques; dashboards never read raw events | Planned (Phase 9) |
| A6 | MinHash/LSH + paragraph hashing for duplicates; never auto-reject | Planned (Phase 10) |
| A7 | Theme = Zod-validated JSON + component registry; no user JS/CSS | Planned (Phase 7) |
| A8 | All mutations through `defineAction` | Implemented + enforced by test |
| A9 | Lazy model accessors (`defineModel`) so imports never connect; builds need no DB | Implemented |
| A10 | Baseline CSP on public pages; strict nonce CSP on /admin, /account | Baseline implemented; nonce in Phase 3 |
| A11 | No global `sanitizeFilter`; Zod-to-primitives at boundaries | Implemented (policy) |
| A12 | Own password + session auth, no verification/OTP/OAuth (D2) | Implemented |
| A14 | Module public entries: index (server), shared, actions, components | Implemented (lint) |
| A15 | `sessions` as a separate module to avoid auth↔users cycle | Implemented |
| A16 | `getAuth()` calls `connection()`; TTL caches use `performance.now()` (Cache Components) | Implemented |
| A13 | Article URLs `/content/[slug]` (D7) | Planned (Phase 7) |
