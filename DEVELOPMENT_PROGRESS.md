# Development Progress

## Current phase
**Phase 1 — Foundation: complete (2026-12-16).** Next: Phase 2 — Authentication & RBAC (awaiting go-ahead).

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

## Files created / modified in Phase 1

- Config: `package.json`, `tsconfig.json`, `next.config.ts`, `eslint.config.mjs`, `.prettierrc.json`, `.prettierignore`, `.gitignore`, `.env.example`, `vercel.json`, `components.json`, `vitest.config.mts`, `playwright.config.ts`
- App: `src/app/layout.tsx`, `src/app/page.tsx` (temporary until Phase 7), `src/app/globals.css` (shadcn), `src/app/api/health/route.ts`, `src/app/api/cron/tick/route.ts`, `src/instrumentation.ts`, `src/env.ts`
- Server: `src/server/db/{connections,model,transaction,all-models}.ts`, `src/server/log/logger.ts`, `src/server/errors/index.ts`, `src/server/http/index.ts`, `src/server/jobs/{model,registry,queue,handlers}.ts`, `src/server/rate-limit/index.ts`, `src/server/storage/index.ts`, `src/server/email/index.ts`
- UI: `src/components/ui/button.tsx`, `src/lib/utils.ts` (shadcn)
- Scripts: `scripts/db-sync-indexes.ts`
- Tests: `tests/support/*`, `tests/unit/{env,errors,http,storage}.test.ts`, `tests/integration/{db,jobs,rate-limit,cron-route}.test.ts`, `tests/e2e/smoke.spec.ts`
- Docs: all `*.md`

## Tests completed

| Suite | Result |
|---|---|
| `npm run typecheck` | ✔ |
| `npm run lint` | ✔ (boundary rule verified to fire on a probe file) |
| `npm test` — 8 files, 48 tests (env, errors, http helpers, storage, DB connections + transactions, job queue incl. concurrency/lease recovery/retries, rate limiting on both stores, cron route auth) | ✔ |
| `npm run build` (no env vars present) | ✔ |
| `npm run test:e2e` — 4 smoke tests (home + headers, cron 401, health degraded without DB, 404) | ✔ |

## Pending tasks — Phase 2 (Authentication & RBAC)

- [ ] users, sessions, roles, permissions, verificationTokens (admin-issued reset), loginAttempts models
- [ ] Password hashing (Argon2id), session tokens (hashed), `__Host-` cookie, sliding expiry, revocation
- [ ] Sign up / sign in / sign out, change password, session list & revoke, admin-issued reset links, CLI reset
- [ ] Permission catalog, system roles seed, rank rules, policies, `requireSession` / `requirePermission` / `authorize`
- [ ] `defineAction` wrapper (+ test asserting every exported action uses it)
- [ ] Login attempt monitoring, progressive lockout, account suspension
- [ ] `npm run seed`, `npm run create-super-admin`
- [ ] Role × permission test matrix; brute-force tests; e2e auth flows (in-memory DB for Playwright)

## Known bugs / limitations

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
| A8 | All mutations through `defineAction` | Planned (Phase 2) |
| A9 | Lazy model accessors (`defineModel`) so imports never connect; builds need no DB | Implemented |
| A10 | Baseline CSP on public pages; strict nonce CSP on /admin, /account | Baseline implemented; nonce in Phase 3 |
| A11 | No global `sanitizeFilter`; Zod-to-primitives at boundaries | Implemented (policy) |
| A12 | Own password + session auth, no verification/OTP/OAuth (D2) | Planned (Phase 2) |
| A13 | Article URLs `/content/[slug]` (D7) | Planned (Phase 7) |
