# Development Progress

## Current phase
**Phase 3 — Admin dashboard shell: complete (2026-12-16).** Next: Phase 4 — Content core (awaiting go-ahead).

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
| 2026-12-16 | 2 | Committed as `b8277bd` |
| 2026-12-16 | 3 | Strict per-request nonce CSP for /admin and /account (proxy.ts); the baseline CSP is no longer sent there; both areas render per request (`instant = false` layouts) |
| 2026-12-16 | 3 | `dashboard.access` permission (Super Admin, Admin, Moderator, Author); layout + per-page guards (`requireAdminPage`, missing permission → 404) |
| 2026-12-16 | 3 | Admin shell: collapsible sidebar (icon rail; sheet on mobile), permission-filtered nav, breadcrumbs, command palette (Ctrl/⌘ K), notifications bell, profile menu |
| 2026-12-16 | 3 | Shared UI: DataTable (URL-driven, cursor pagination, sortable headers, responsive columns), toolbar (debounced search + filters), DateRangePicker (UTC days, presets), StatCard (change vs a named period), daily column chart (tooltip + table view), PageHeader, EmptyState, RelativeTime; loading/error/not-found states |
| 2026-12-16 | 3 | Keyset pagination helper (`src/server/db/pagination.ts`) |
| 2026-12-16 | 3 | Notifications module (model, service, mark-read action); role changes and reinstatements notify the user |
| 2026-12-16 | 3 | Pages: Overview (real user/session/audit figures + sign-ups chart; traffic shows an honest empty state), Users list + detail (role, suspend/reinstate, reset link, sign out everywhere, recent activity), Audit log (filters, date range), Settings (registration), Notifications |
| 2026-12-16 | 3 | Full jsx-a11y recommended lint rules; card titles can render as headings |

## Files created / modified in Phase 3

- Modules: `src/modules/notifications/**` (new); `users/{queries,service,schemas,model,index}.ts`; `audit/{queries,index}.ts`; `settings/actions.ts`; `rbac/{permissions,system-roles}.ts`
- Server: `src/server/db/pagination.ts`, `src/server/db/all-models.ts`
- Lib: `src/lib/{csp,search-params,date-range,format}.ts`
- App: `src/proxy.ts`, `src/app/admin/**` (layout, pages, `_components`, `_lib`), `src/app/account/layout.tsx`
- UI: `src/components/shared/{page-header,empty-state,stat-card,date-range-picker,relative-time}.tsx`, `src/components/shared/data-table/*`, `src/components/shared/charts/daily-column-chart.tsx`; shadcn `sidebar, sheet, dropdown-menu, command, dialog, popover, calendar, breadcrumb, select, switch, tooltip, avatar, chart, skeleton, textarea, scroll-area, input-group`; `card.tsx` (`as` prop); `src/hooks/use-mobile.ts` (rewritten with useSyncExternalStore); `src/components/shared/skeleton.tsx` removed in favour of the shadcn one
- Config: `next.config.ts` (baseline CSP excludes /admin and /account; Permissions-Policy cleanup), `eslint.config.mjs` (jsx-a11y recommended)
- Tests: `tests/unit/{search-params,date-range,csp,admin-nav,format}.test.ts`, `tests/integration/{pagination,admin}.test.ts`, `tests/integration/actions.test.ts` (new actions), `tests/e2e/{admin,csp}.spec.ts`, `tests/e2e/{helpers,fixtures}.ts`, `tests/e2e/start-server.ts` (seeded test Super Admin)
- Docs: all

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

| Suite (Phase 3) | Result |
|---|---|
| `npm run typecheck`, `npm run lint` (now incl. jsx-a11y recommended) | ✔ |
| `npm test` — 21 files, **216 tests** (adds: keyset pagination forward/backward/ties/tampered cursors, users and audit queries incl. permission refusals, stats zero-fill, notification ownership and link sanitizing, settings and notification actions, CSP builders, nav filtering per role, URL/date-range parsing, formatting) | ✔ |
| `npm run test:e2e` — **16 tests** (adds: nonce on every script, no CSP violations, fresh nonce per request; public baseline CSP; no dashboard for registered users; full shell for Super Admin incl. chart table view and command palette; role change → notification → nav and page access change; 360 px layout with sheet sidebar and no horizontal overflow) | ✔ |
| `npm run build` | ✔ (/admin/** and /account/** dynamic) |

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

## Pending tasks — Phase 4 (Content core)

- [ ] posts, postRevisions, categories (tree, cycle prevention, ordering), tags
- [ ] Workflow state machine + settings; CRUD; revisions list/compare/restore
- [ ] Scheduling job; slug history → redirects; audit logging
- [ ] Admin: posts/categories/tags tables (reuse DataTable), content counts on Overview, command-palette content search
- [ ] Evaluate Vercel Workflow vs the Mongo queue for scheduled publishing (ARCHITECTURE.md §16.5)
- [ ] Spec tests 1, 3, 4, 9

## Known bugs / limitations

- **Intermittent Vitest start-up failure (dev only, open):** occasionally every suite fails before running any test, with "Vitest failed to find the current suite" at `tests/support/setup-env.ts` (or, with that hook removed, "Cannot read properties of undefined (reading 'config')" at the first `describe`), meaning test files see a second instance of the `vitest` module. Seen 3 times, always within a minute or two of creating or bulk-editing files; reruns then pass. Ruled out: Vitest's module cache (it still failed once with `fsModuleCache` off), drive-letter casing of the working directory, editor test extensions, duplicate `vitest` installs. Not reproducible on demand (11 targeted attempts passed). No production impact. Workaround: rerun. If it appears in CI, capture `DEBUG=vite:*` output.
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
| A10 | Baseline CSP on public pages; strict nonce CSP on /admin, /account | Implemented (e2e-verified) |
| A11 | No global `sanitizeFilter`; Zod-to-primitives at boundaries | Implemented (policy) |
| A12 | Own password + session auth, no verification/OTP/OAuth (D2) | Implemented |
| A14 | Module public entries: index (server), shared, actions, components | Implemented (lint) |
| A15 | `sessions` as a separate module to avoid auth↔users cycle | Implemented |
| A16 | `getAuth()` calls `connection()`; TTL caches use `performance.now()` (Cache Components) | Implemented |
| A17 | `dashboard.access` permission gates /admin (custom roles work without rank thresholds) | Implemented |
| A18 | Every admin page guards itself (`requireAdminPage`); missing permission → 404; the layout check is UX only | Implemented |
| A19 | Admin tables: URL state + keyset pagination on (field, _id); only non-null sort fields | Implemented |
| A20 | Admin and account layouts read the session first (`instant = false`): no static shell, which nonces require | Implemented |
| A13 | Article URLs `/content/[slug]` (D7) | Planned (Phase 7) |
