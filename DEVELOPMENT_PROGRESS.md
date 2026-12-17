# Development Progress

## Current phase
**Story Importer (I1–I5): complete (2026-12-17).** I1 `5f54663`, I2 `9cd949b`, I3 `6e99f07`, I4 `0ceec5f`; I5 (hardening and docs) is the current change. Phase 11 (SEO) is `d424909`, Phase 10 (moderation) `3c937ba`, Phase 9 (analytics) `8d49dc6`. Next: awaiting instructions (Phase 12 — release hardening — or AI assistance for the importer, deferred).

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
| 2026-12-16 | 3 | Committed as `4225df6` |
| 2026-12-16 | 4 | Posts: working copy + `live` public copy, all spec fields of this phase (title, subtitle, slug, excerpt, body, category, tags, visibility, SEO, source, status, scheduling, revisions, editorial notes); optimistic concurrency |
| 2026-12-16 | 4 | Workflow as a pure rule set shared by service and UI: submit, withdraw, approve, request changes, publish, schedule, unschedule, archive, unarchive, flag, unflag; admin override; settings `requireReview`, `publishOnApprove` (Settings page card) |
| 2026-12-16 | 4 | Scheduling: exact-time visibility by query, `posts.publishScheduled` job + cron-tick sweep to record it and notify; Vercel Workflow evaluated, not adopted (ARCHITECTURE.md §16.8) |
| 2026-12-16 | 4 | Revisions: snapshot on content change, list, compare (fields + word diff), restore as a new revision |
| 2026-12-16 | 4 | Trash (soft delete) and restore-as-draft; archive; moderation flag hides live posts |
| 2026-12-16 | 4 | Categories (nested ≤ 4 levels, ordering, visibility, SEO, cycle/depth checks, path rewrite on rename/move, delete with post reassignment) and tags (case-insensitive unique, picker search, delete unlinks posts) |
| 2026-12-16 | 4 | Authors module core (profile created on first post); redirects module (slug changes → 301, no chains/loops) |
| 2026-12-16 | 4 | Document model for post bodies (`src/editor/document.ts`: schema with safe links, plain-text conversion, derived word count/reading time/TOC/links) and a safe React renderer; plain-text body input until Phase 5 |
| 2026-12-16 | 4 | Admin UI: Posts (status tabs with counts incl. review queue, filters, trash), New post, Edit post (form, status panel, editorial notes), Revisions, Categories (tree manager), Tags; Overview content counts; command-palette post search; breadcrumbs for sub-pages |
| 2026-12-16 | 4 | Interim public pages: `/` lists latest public posts, `/content/[slug]` renders the live copy with metadata and slug redirects (themed site in Phase 7) |
| 2026-12-16 | 4 | Workflow notifications to authors |
| 2026-12-16 | 5 | Document schema v2 (code, divider, callout, tables, video embeds, custom HTML, underline/strike, alignment) with canonical normalization and server validation (`prepareDocument`); sanitizer with an XSS corpus; embed allowlist |
| 2026-12-16 | 5 | TipTap editor: Simple and Advanced modes (per-user preference), toolbar, slash menu, drag handle, link/embed/HTML panels, table tools, code language and callout tone selectors; Preview toggle |
| 2026-12-16 | 5 | Renderer for every node: server-side Shiki highlighting, click-to-load embed facade, re-sanitized custom HTML; CSP `frame-src` for YouTube/Vimeo only |
| 2026-12-16 | 5 | Autosave with recovery banner; conflict panel (compare / load latest / overwrite); the edit form no longer remounts on version changes |
| 2026-12-16 | 5 | Checks panel, search-result preview, local writing assistant (readability, keywords) behind a `WritingAssistant` interface |
| 2026-12-16 | 6 | Author profiles: bio, topics, social links, slug, verification, follower count; self-service editor (`/account/author`) and admin editor |
| 2026-12-16 | 6 | Admin Authors list (search, verification filter, sort) and detail (edit, verify with notification, post figures) |
| 2026-12-16 | 6 | Author dashboard "My writing" with real post figures; `getAuthorPostStats` scoped to the author and reviewers |
| 2026-12-16 | 6 | Follows module (idempotent follow/unfollow, exact counts under concurrency) and `/account/following`; `/account/preferences` (editor mode) |

## Files created / modified for the Story Importer
- **I1 backend:** `src/modules/importer/` — `url.ts` (Wayback parsing, normalisation, address checks), `fetch/safe-fetch.ts` (SSRF-safe fetch with connect-time DNS check, size/time/redirect limits, charset decoding), `adapters/` (`wayback`, `live`), `extract/` (`dom`, `clean`, `blocks`, `metadata`, `classify`, `pipeline`), `model.ts` (`importSources`, `importRecords`), `service.ts`, `actions.ts`, `shared.ts`; permission `importer.manage` (Super Admin only); dependencies `linkedom`, `@mozilla/readability`, `undici`
- **I2 dashboard:** `/admin/importer` (import form with live source detection and options), `/history` (status filter, retry, open draft), `/sources` (profiles), `/[id]` (result, raw text, retrieval, audit history); nav item "Story Importer"; breadcrumbs only name sections the viewer can open
- **I3 drafts:** `createDraftFromImport` (claim lock, category suggestion, tags by name via `findOrCreateTagsByName`, imported source and attribution), `/admin/importer/[id]/compare` (word diff, shared `TextDiff` also used by revisions), `/admin/posts/[id]/preview` with shared article parts
- **I4 rights:** rights panel and `setImportRights`; posts gain `series`, `contentWarnings`, `provenance`; publish guard in `makeLive`; `updateImportProvenance` (unschedules on withdrawn rights); editor fields and public display
- **I5 hardening:** wrapper-chain collapsing and a Readability depth limit (a 5 000-level page went from 15.7 s to 0.35 s); hostile-page tests; action-level authorization tests; docs
- Tests: `tests/unit/importer-extract.test.ts`, `importer-fetch.test.ts`, `importer-draft.test.ts`, `importer-hostile.test.ts`; `tests/integration/importer.test.ts`, `importer-actions.test.ts`, posts series/warnings tests; `tests/e2e/importer.spec.ts` (access, profiles, draft → preview → compare → rights; the e2e server seeds one import from a fixture page, no network)

## Files created / modified in Phase 11
- `src/lib/jsonld.ts` (Organization, WebSite, Person, BlogPosting, BreadcrumbList, FAQPage builders; `serializeJsonLd` escapes `<` and line separators), `src/lib/sitemap.ts` (XML, index, 5 000-URL chunks), `src/server/ssrf.ts` (blocked-address check)
- `src/modules/seo/`: `health.ts` (pure rules, score, internal-link detection, link suggestions), `linkcheck.ts` (SSRF-guarded external checker), `service.ts` (health report, broken links, link-check run, daily enqueue), `sitemap.ts`, `jobs.ts` (`seo.checkLinks`), `actions.ts`, `model.ts` (`seoLinkChecks`), `components/` (settings form, "Check links now")
- `src/modules/redirects/`: `rules.ts` (pure loop/chain/reserved-path rules), `manager.ts` (list, save, delete, hit-counting resolve, audited), `actions.ts`, `components/redirect-manager.tsx`
- `src/modules/posts/seo.ts`: crawlable-post queries for the sitemap and live-post facts for the health report
- Routes: `/sitemap.xml` (index), `/sitemaps/[chunk]` (chunk 0 = home, article index, categories and authors with posts; 1..n = articles), `robots.ts` (settings-driven), `(site)/[...path]` (manager redirects, otherwise 404), `/admin/seo`, `/admin/redirects`; nav items "SEO" and "Redirects"
- Pages: article page emits BlogPosting + BreadcrumbList; home page emits Organization + WebSite
- Settings: new `seo` group (`seo.manage`): allow indexing, extra disallowed paths, `sameAs` profile links
- Cron tick queues one link check per day (`enqueueDailyLinkCheck`)
- Tests: `tests/unit/seo-pure.test.ts` (34), `tests/integration/seo.test.ts` (7), `tests/e2e/seo.spec.ts` (3), cron route test updated

## Files created / modified in Phase 10
- `src/modules/moderation/`: `text.ts` (normalisation, 5-word shingles, 128-slot MinHash, 32×4 LSH bands, trigrams, paragraph hashes), `detectors.ts` (pure detectors returning explained signals), `analyzer.ts` (score = clamp(Σ weight × severity), bands), `model.ts` (`spamDetections`, `contentFingerprints`, `contentParagraphs`, `moderationReports`, `moderationActions`), `service.ts` (post analysis, duplicate search, comment screening, reader reports, queues, decisions, suspicious accounts), `jobs.ts` (`moderation.analyzePost`), `actions.ts`, `shared.ts`, `components/` (report dialog, item actions, rules form)
- `src/app/admin/moderation/` (queue page with four queues) and `/admin/moderation/rules` (scoring configuration); nav item "Moderation"
- Settings: new `moderation` group (`moderation.rules.manage`): on/off, review and high-priority thresholds, near-duplicate similarity, thin-content words, extra spam phrases; `updateModerationSettingsAction`
- Hooks: post save/transition actions enqueue `moderation.analyzePost` and drain it in `after()`; comments call `screenComment` before publishing (high risk is held with reasons) and record medium/high results in the queue; "Report" buttons on comments and articles
- Posts: `getPostForAnalysis`, `listPostsForComparison`, `listRecentPostTitles`, `getAuthorRecentActivity`, `listExistingPostIds`
- Jobs: `enqueueJob` registers all handlers on first use (any process that enqueues work can describe it)
- Tests: `tests/unit/moderation-text.test.ts`, `tests/integration/moderation.test.ts`, `tests/e2e/moderation.spec.ts`, fixtures in `tests/support/articles.ts`

## Files created / modified in Phase 9
- `src/modules/analytics/`: `model.ts` (events, sessions, daily aggregates; 180-day TTL on raw data), `classify.ts` (bots, device, channel, cookieless visitor id), `schemas.ts` (strict collect payload), `collect.ts` (idempotent ingestion, server events), `rollup.ts` (daily roll-ups), `queries.ts` (site, post, author, real-time reports), `jobs.ts`, `actions.ts`, `components/*`
- `src/app/t.js/route.ts` (tracker), `src/app/api/collect/route.ts`, `src/app/api/export/analytics/route.ts` (CSV), `src/app/admin/analytics/` (site and per-post pages), real traffic on `/admin` and `/admin/author`
- Hooks: `reactions` and `comments` record like/bookmark/comment events; cron tick rolls up recent days; `analytics` settings group and card; `SiteFrame` loads the tracker (not in theme preview)
- Posts: `getPostAnalyticsRef`, `getPostBasics`, `listPostBasics`, `listPostIdsByAuthor`
- Tests: `tests/integration/analytics.test.ts`, `tests/unit/analytics-classify.test.ts`, `tests/e2e/analytics.spec.ts`

## Files created / modified in Phase 8
- Media: `src/modules/media/` (`model.ts`, `processing.ts` magic-byte sniffing + sharp re-encode, `service.ts`, `actions.ts`, `components/media-library.tsx`), `src/server/storage/` (`mongo` driver + `mongo-model.ts`), `src/lib/media-url.ts`, `src/app/media/[id]/[width]/route.ts`, `src/app/admin/media/page.tsx`
- Editor: `image` block (`src/editor/document.ts`, `extensions.ts`, `render.tsx`, `rich-editor.tsx` image panel); posts store `derived.mediaIds` and `featuredMediaId` (cover image), validated on save; usage queries in `posts/queries.ts`
- Reactions: `src/modules/reactions/` (likes, bookmarks, `components/reaction-bar.tsx`), `/account/bookmarks`
- Comments: `src/modules/comments/` (model, service, actions, `comments-section.tsx`, `moderation-queue.tsx`), `/admin/comments`, `/account/comments`, comments settings card, `src/site/components/engagement.tsx`
- Posts: `getPublicPostRefs`, `listPublicPostsByIds`; stale autosaves are ignored server-side
- Tests: `tests/integration/media.test.ts`, `engagement.test.ts`, additions to `editor.test.ts` and `editor-schema.test.ts`, `tests/e2e/engagement.spec.ts`

## Files created / modified in Phase 7
- Themes module: `src/modules/themes/` (`schemas.ts` Zod theme config + enums, `presets.ts` six presets, `css.ts` safe CSS variables, `model.ts` `themes` singleton, `service.ts` draft/publish/rollback with audit, `actions.ts`, `components/theme-editor.tsx`)
- Posts: `liveText` + text index (`model.ts`), `liveFields()` (`service.ts`), `public.ts` (summaries, search, related, adjacent, category/author counts), `shared.ts` (`PublicPostSummaryDTO`)
- Authors/tags: `getPublicAuthorBySlug`, `getPublicAuthorsByIds`, `getTagBySlug`; taxonomy/author/follow actions call `updateTag`
- Site: `src/site/data.ts` (cached loaders), `src/site/listing.tsx`, `src/site/components/*` (frame, cards, search box, progress, share, follow), `src/lib/seo.ts`
- Routes: `src/app/(site)/` (`/`, `/content`, `/content/[slug]`, `/category/[...path]`, `/tag/[slug]`, `/author/[slug]`, `/search`), `src/app/api/theme-preview/route.ts`, `src/app/admin/theme/page.tsx`, nav item "Theme"
- Tests: `tests/unit/theme.test.ts`, `tests/unit/seo.test.ts`, `tests/integration/site.test.ts`, `tests/e2e/site.spec.ts`

## Files created / modified in Phase 6

- Modules: `src/modules/authors/{model,schemas,shared,service,queries,actions,index}.ts` + `components/{author-profile-form,verify-author-button}.tsx`; `src/modules/follows/**` (new); `users/components/preferences-form.tsx`; `posts/queries.ts` (`getAuthorPostStats`)
- App: `account/{author,preferences,following}/page.tsx`, `account/layout.tsx`; `admin/authors/{page,[id]/page}.tsx`, `admin/author/page.tsx`; `admin/_lib/nav.ts`, `_components/nav-icon.tsx`
- Server: `src/server/db/all-models.ts`
- Tests: `tests/integration/authors.test.ts`, `tests/e2e/authors.spec.ts`, `tests/unit/admin-nav.test.ts`
- Docs: all

## Files created / modified in Phase 5

- Editor: `src/editor/{document,embed,sanitize,extensions,validate,render,highlight,embed-facade,rich-editor,slash,analysis,assistant}.ts(x)`
- Posts module: `schemas.ts` (`doc`, autosave schema), `model.ts` (`PostAutosaves`), `service.ts` (document pipeline, autosave), `queries.ts`/`shared.ts` (`doc` in the editor DTO, `AutosaveDTO`), `actions.ts` (autosave, discard, latest), `components/{post-form,post-insights,conflict-panel}.tsx`
- Users module: editor-mode preference (`service`, `schemas`, `actions`)
- App: `admin/posts/{new,[id]}/page.tsx`, `globals.css` (article and editor typography), `src/lib/csp.ts`, `src/server/db/all-models.ts`
- Dependencies: `@tiptap/*` (react, pm, starter-kit, table, drag-handle-react, suggestion, placeholder, text-align), `shiki`, `sanitize-html`
- Tests: `tests/unit/{editor-schema,analysis}.test.ts`, `csp.test.ts`; `tests/integration/editor.test.ts`; `tests/e2e/editor.spec.ts` (content.spec adapted to the editor)
- Docs: all

## Files created / modified in Phase 4

- Modules (new): `src/modules/posts/{model,schemas,workflow,service,queries,public,jobs,actions,shared,index}.ts` + `components/{post-form,tag-picker,workflow-panel,editorial-notes,restore-revision-button,status-badge}.tsx`; `src/modules/categories/**` (incl. `actions.ts`, `components/category-manager.tsx`); `src/modules/tags/**` (incl. `actions.ts`, `components/tag-dialogs.tsx`); `src/modules/authors/{model,service,index}.ts`; `src/modules/redirects/{model,service,index}.ts`
- Modules (changed): `users/{service,index}.ts` (`linkAuthorProfile`, `getDisplayNames`), `settings/{definitions,actions}.ts` (workflow group + action)
- Editor: `src/editor/{document.ts,render.tsx}`; Lib: `src/lib/slug.ts`
- Server: `src/server/db/all-models.ts`, `src/server/jobs/handlers.ts`; `src/app/api/cron/tick/route.ts` (scheduled sweep)
- App: `src/app/admin/{posts/**,categories/page.tsx,tags/page.tsx}`, `admin/page.tsx` (content counts), `admin/settings/{page,workflow-settings-form}.tsx`, `admin/_lib/nav.ts`, `admin/_components/{nav-icon,command-menu}.tsx`; `src/app/page.tsx`, `src/app/content/[slug]/page.tsx`, `globals.css` (article typography)
- UI: shadcn `alert-dialog`; dependency `diff`
- Tests: `tests/unit/{workflow,document}.test.ts`, `tests/unit/admin-nav.test.ts`; `tests/integration/{posts,taxonomy,content-actions}.test.ts`; `tests/e2e/content.spec.ts`, `tests/e2e/{fixtures,helpers,start-server}.ts` (seeded test author/moderator accounts), `tests/e2e/{admin,csp}.spec.ts` (palette placeholder; nonce check on server HTML)
- Docs: all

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

| Suite (Phase 10) | Result |
|---|---|
| `npm run check` (typecheck, lint, tests, build) | ✔ |
| `npm test` — 39 files, **445 tests** (adds spec test 5: an identical, reformatted or lightly reworded resubmission is detected (exact, normalised, near-duplicate) and reaches the duplicates queue with the matched article; false-positive fixtures: independent articles on the same topic are not flagged; authors never learn which article matched; trashed originals stop matching; analysis is idempotent, clears itself after a rewrite and never changes post status; spam, keyword stuffing, repetition, gibberish and thin-content signals; scoring thresholds and blocked phrases; comment screening (high risk held with reasons, normal comments published); reader reports (one per user, own content and private posts refused, priority from several reports); decisions with immutable action rows and audit entries; false-positive suppression; permissions for queue, decisions and rules; suspicious accounts without emails) | ✔ |
| `npm run test:e2e` — duplicate copy reaches the moderator queue, "False positive" clears it, moderators cannot open the rules page, authors cannot open the queue | ✔ (24 tests; in the final full run 17 passed and 7 failed, 5 of them for environment reasons and 2 from timing under parallel load; every one passed when rerun, see limitations) |

| Suite (Phase 9) | Result |
|---|---|
| `npm run check` (typecheck, lint, tests, build) | ✔ |
| `npm test` — 37 files, **420 tests** (adds spec test 6: retried beacons, repeated reloads and the same session never double-count; bot, DNT and invalid input; query strings never stored; non-public posts ignored; roll-up idempotency and stored = on-demand numbers; bounce/engagement; permission scoping for site/post/author/real-time; server-side events; payload and channel classification) | ✔ |
| `npm run test:e2e` — real browser sends events, bot/DNT/garbage requests are accepted silently but not counted, dashboard shows one article view for a reload, CSV export, authors refused | ✔ |

| Suite (Phase 8) | Result |
|---|---|
| `npm run check` (typecheck, lint, tests, build) | ✔ |
| `npm test` — 35 files, **404 tests** (adds: upload validation (non-images, SVG, fake PNG, empty, oversized, pixel bombs), metadata stripping, variant selection, dedupe, owner/admin library permissions, media in posts (missing ids refused, usage, delete blocked while used, cover image), likes/bookmarks idempotency and public-only targets, comment moderation states, depth limit, duplicate and link holds, edit window, placeholders, moderator-only actions with audit and notifications, stale autosave) | ✔ |
| `npm run test:e2e` — **22 tests** (adds: upload refusal and success, alt text, cover and inline image in a post, image loads for readers, like/save, comment held then approved by a moderator, guests see it only after approval) | ✔ |

| Suite (Phase 7) | Result |
|---|---|
| `npm run check` (typecheck, lint, tests, build) | ✔ |
| `npm test` — 33 files, **377 tests** (adds: theme schema/CSS/preset rules, SEO metadata and noindex rules, public listing/search/related/adjacent visibility, unapproved and scheduled content never public, author DTO without internal ids) | ✔ |
| `npm run test:e2e` — **21 tests** (adds: admin publishes post and theme; reader browses, searches, sees follow prompt, unknown page 404, anonymous preview refused). One run of `editor.spec.ts` failed under full-suite load and passed on rerun (flaky timing, not reproduced alone) | ✔ |

| Suite (Phase 6) | Result |
|---|---|
| `npm run check` (typecheck, lint, tests, build) | ✔ |
| `npm test` — 30 files, **346 tests** (adds: profile edit/ownership/audit, slug and link validation, admin edit and verify (idempotent, one notification), admin list filters, follow idempotency and concurrent counts, self/unknown follow refusal, author figures scoping) | ✔ |
| `npm run test:e2e` — **20 tests** (adds: author edits profile and preference, sees dashboard, cannot open the admin author list; admin verifies) | ✔ |


| Suite (Phase 5) | Result |
|---|---|
| `npm run check` (typecheck, lint, tests, build) | ✔ |
| `npm test` — 29 files, **336 tests** (adds: schema round trip against the TipTap schema, normalization, XSS corpus, embed parsing, analysis and assistant, rich saves, htmlBlock permission, autosave privacy/staleness/validation, CSP frame-src) | ✔ |
| `npm run test:e2e` — **19 tests** (adds: rich editor typing, slash menu, mode persistence, formatting round trip, autosave recovery; conflict panel and load-latest) | ✔ |


| Suite (Phase 4) | Result |
|---|---|
| `npm run typecheck`, `npm run lint` | ✔ |
| `npm test` — 26 files, **278 tests** (adds: every workflow transition per role; document schema/link safety, conversion round-trip, derived fields, slugs; posts service incl. spec 1/3/4/9, concurrency conflicts, revisions compare/restore, slug redirects and reservations, workflow settings, flags, unlisted posts, category subtree filters, counts, reassignment; categories tree/cycles/depth/delete; tags; content actions incl. unauthenticated/forbidden and atomic taxonomy deletes) | ✔ |
| `npm run test:e2e` — **17 tests** (adds: author creates a draft → it is not public → another author gets 404 → submit → moderator approves from the review queue → author publishes → readers see it on `/content/…` and the home page → author notified; no CSP violations or page errors) | ✔ |
| `npm run build` | ✔ |

Spec scenarios now covered: **1** (author cannot edit another author's private draft — unit, integration, e2e), **2**, **3** (unapproved content never public — integration, e2e), **4** (scheduled content publishes at its time; job idempotent — integration), **8** (unauthorized requests fail — incl. content actions), **9** (archived/deleted posts leave the site; restore is a non-public draft — integration).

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

## Pending tasks — next

- [x] Phase 7 done
- [x] Phase 8 done (see limitations)
- [x] Phase 9 done (see limitations)
- [x] Phase 10 done (see limitations)
- [x] Phase 11 done (see limitations)
- [ ] Phase 11 leftovers: FAQ structured data (the builder exists; it needs an FAQ/accordion editor block, which does not exist yet), tag pages in the sitemap, Person data on author pages, per-post canonical/SEO fields in bulk, theme customizer polish and the drag-order layout builder for homepage sections, Lighthouse run, link-picker in the editor using the suggestions
- [ ] Phase 10 leftovers: assignment/claiming of queue items, request-changes/suspend actions inside the queue (use the post workflow and Users page), moderation-event notifications for moderators, account-level `spamDetections`, per-detector weights in the UI, load test of the duplicate search on 10⁵ posts (not run here)
- [ ] Phase 9 leftovers: consent-cookie mode (returning visitors), HyperLogLog unique visitors across days, author performance score, UTM campaign registry/first-vs-last touch, hourly grain, month grain, `posts.stats` counters, load test at 10M events (not run here), chart per-source drill-downs
- [ ] Phase 8 leftovers: media folders, author avatars/covers, newsletter (double opt-in) and email notifications (no email provider yet, D2), comment likes, guest comments, presigned direct uploads to S3/R2 for files over 4 MB, usage counting as a job (computed on demand today)
- [ ] Phase 7 leftovers: author slug-change redirect, internal-link picker in the editor, trending/popular sections (need Phase 9 analytics), sitemap/robots/JSON-LD (Phase 11)
- [ ] Carried forward: bookmarks and comments in the user dashboard (Phase 8), avatars/covers (Phase 8), public author page + follow button + author-slug redirects (Phase 7), images/figures (Phase 8), internal-link picker (Phase 7), more embed providers, themed preview (Phase 7)

## Known bugs / limitations
- **Phase 11:** the sitemap lists home, the article index, categories and authors with public posts, and articles (tags are not listed); the health report reads the newest 2 000 live articles; the link checker verifies internal links against the database and at most 150 external links per run (HEAD, then a 1-byte GET), never follows redirects, treats 401/403/429 as "exists", and skips private, loopback and link-local addresses (SSRF guard); DNS is resolved separately from the request, so a rebinding host is not fully excluded (only a status code is read, no body is stored); the link check runs once a day from the cron tick, or on request when a tick runs; manager redirects resolve only for addresses no page owns (an existing page always wins); redirects to an address with a query string are matched on the path only; redirects, like missing posts, are streamed under Cache Components, so they answer HTTP 200 with a browser-side redirect rather than a 301/302 status (see SECURITY.md); FAQ and Person structured data are not emitted; Lighthouse was not run.
- **Phase 10:** signals are heuristics (phrase lists, link counts, repetition, character patterns): they will miss clever spam and can flag unusual but legitimate writing, which is why nothing is removed automatically and moderators can mark false positives; no language-specific analysis (gibberish and stuffing checks are tuned for Latin text); near-duplicate search compares up to 10 LSH candidates per post and the title-similarity scan reads the 2 000 most recent titles; comment duplicates are exact-text only; suspicious accounts are computed live from the last 30 days of comments (≥ 3 rejected and ≥ 50 %); posts are analysed on save/transition (not on autosave), so an edit made through a path that skips those actions is analysed at the next save; queue items are not assignable.
- **Phase 9:** no returning-visitor metrics (needs a consent cookie), no cross-day unique visitors, no author performance score, no campaign registry; the 10M-event dashboard target was not load-tested; real-time reads raw events of the last 30 minutes; on-demand roll-up covers at most 31 missing days per request (the page says when totals may be incomplete); country needs a host header (`x-vercel-ip-country`), otherwise empty; staff browsing the public site are counted like readers; unload beacons depend on the browser, so very short visits can be missed (events are also sent 1.5 s after they happen).
- **Phase 8:** images only (no documents/video); uploads max 4 MB; storing images in MongoDB suits blog-sized libraries but not large media collections; no media folders yet; editing an inserted image's alt text means re-inserting it; no avatars or author covers; no newsletter or email notifications; only in-app notifications; a deleted image's cached public URL can remain in browser/CDN caches (immutable caching); the comment text is plain text (no formatting, no mentions); reaction and comment widgets load after the article (client fetch).
- **Phase 7:** no trending/popular sections (analytics, Phase 9); two fonts only (Geist sans, Source Serif 4); card variants classic/horizontal/compact/text; `liveText` exists only for posts published after Phase 7, so older live copies are searchable by title/excerpt only until republished; pages still answer HTTP 200 for missing posts under Cache Components (404 page carries `noindex`); members-only bodies are cached server-side and rendered only to signed-in readers; author slug changes do not redirect yet; JSON-LD, sitemap and robots arrive in Phase 11; Lighthouse was not run in this environment.

- **Public post pages answer 200 for missing posts and redirects (interim):** with Cache Components, request-time `notFound()`/`redirect()` stream after the status is sent (not-found pages carry `noindex`; redirects happen in the browser). Phase 7 makes post pages cached/prerendered on demand so these become real 404/308 responses (SECURITY.md).
- **Authors cannot create tags**, only pick existing ones (creating needs `tag.manage`). Intended; revisit if authors need it.
- **Editor gaps (deliberate, see ARCHITECTURE.md §16.9):** no images yet (Phase 8), no internal-link picker (Phase 7), only YouTube/Vimeo embeds, autosave is server-side only (no offline copy), Preview is the read-only editor view rather than the themed page. Typing speed on very long documents is not yet profiled.
- **Intermittent Vitest start-up failure (dev only, open):** occasionally every suite fails before running any test, with "Vitest failed to find the current suite" at `tests/support/setup-env.ts` (or, with that hook removed, "Cannot read properties of undefined (reading 'config')" at the first `describe`), meaning test files see a second instance of the `vitest` module. Seen 3 times in Phase 3 and 3 more in Phase 4, and consistently in Phase 11 when run from the Git Bash tool while the same command passed from PowerShell (three consecutive runs once, right after creating test files); reruns then pass. Ruled out: Vitest's module cache (it still failed once with `fsModuleCache` off), drive-letter casing of the working directory, editor test extensions, duplicate `vitest` installs. Not reproducible on demand (11 targeted attempts passed). No production impact. Workaround: rerun. If it appears in CI, capture `DEBUG=vite:*` output.
- By design (tracked in SECURITY.md): public-page CSP allows inline scripts; no email verification/OTP.
- Not yet configured by the owner: Atlas connection string in `.env.local` / Vercel, external cron pinger.

## Architectural decisions log

| # | Decision | Status |
|---|---|---|
| A1 | Modular monolith; background work via Mongo job queue drained by cron route + `after()` (no worker process on Vercel Hobby) | Implemented (queue) |
| A2 | Separate analytics DB connection | Implemented |
| A3 | Content stored as ProseMirror JSON, rendered via RSC renderer | Implemented |
| A4 | Working copy vs `live` snapshot on posts; scheduled posts visible by query-time `live.publishedAt ≤ now` | Implemented |
| A5 | Rollups with replace semantics + HLL uniques; dashboards never read raw events | Planned (Phase 9) |
| A6 | MinHash/LSH + paragraph hashing for duplicates; never auto-reject | Implemented (Phase 10) |
| A55 | Analysis never changes a post or rejects anything: it stores an explained score and raises a queue item; moderators decide (post decisions stay in the existing workflow with its permission checks) | Implemented |
| A56 | Duplicate search: exact and normalised hashes, LSH band candidates verified by exact Jaccard on 5-word shingles (default ≥ 70%), title hash + trigram similarity, paragraphs ≥ 25 words (ignored when more than 5 posts share them); trashed posts never match | Implemented |
| A57 | Authors only learn "similar to an existing article"; the matched content is shown to moderators only. A moderator's "false positive" suppresses the same item until the content changes | Implemented |
| A58 | Comments: cheap synchronous screening; only high risk is held (with the reasons), medium is published and queued; analysis of posts runs after the response (`after()` + job queue, daily cron as backstop) | Implemented |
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
| A13 | Article URLs `/content/[slug]` (D7) | Implemented (interim page); themed in Phase 7 |
| A21 | Posts store only `categoryId`; category subtrees and names resolved at query time (no denormalized category paths on posts) | Implemented |
| A22 | Post workflow = pure `allowedActions()` shared by service and UI; transitions are conditional updates on the expected status | Implemented |
| A23 | Scheduled publishing: `live` written at schedule time + query-time visibility; job/sweep only records it. Vercel Workflow not adopted | Implemented |
| A24 | Revisions only on content change (stable hash); workflow events in audit log + editorial notes; restore = new revision | Implemented |
| A25 | Optimistic concurrency on posts (`version`/`baseVersion` → `CONFLICT`) | Implemented |
| A26 | Public URL changes at (re)publish; 301s without chains; slugs reserved by trash, live copies and redirects | Implemented |
| A27 | Soft delete (trash) for posts; restore returns a non-public draft | Implemented |
| A28 | Cross-module deletes (category/tag) orchestrated in the action, one transaction; each module writes only its own collections | Implemented |
| A29 | Plain-text body input converted to the final document model (still accepted as `body`; `doc` wins) | Implemented |
| A30 | Content schema v2 is a superset of v1; editor output is normalized to one canonical stored form before validation | Implemented |
| A31 | The server never trusts editor JSON: strict Zod + ProseMirror schema check + sanitizer; `htmlBlock` needs `post.htmlBlock` for new/changed blocks | Implemented |
| A32 | Embeds stored as provider + id; click-to-load facade; `frame-src` limited to YouTube-nocookie and Vimeo player | Implemented |
| A33 | Code highlighting with Shiki on the server, rendered as token spans (no HTML injection) | Implemented |
| A34 | Autosave = one recovery draft per (post, user) in its own collection, not revisions; IndexedDB mirror skipped | Implemented |
| A35 | Edit form follows server version only when clean; conflicts keep the author's text and offer compare / load latest / overwrite | Implemented |
| A36 | Editor mode is a per-user preference; forcing a mode per role deferred | Implemented (partial) |
| A37 | Writing assistant behind an interface with a local default; unsupported capabilities are reported, not faked | Implemented |
| A38 | Author profile = public data only; verification is a separate permission (`author.verify`) and not part of the self-edit schema | Implemented |
| A39 | Follows in their own module; the follower counter changes only with an inserted/deleted row, in one transaction; no module writes another's collection | Implemented |
| A40 | Author figures computed on demand from posts (no job-maintained stats yet), scoped to the author and reviewers | Implemented |
| A41 | Theme = Zod-validated JSON (hex colours, enums, same-site or http(s) links); no free CSS/HTML/JS. Draft, published and ≤20 versions in one `themes` doc; rollback republishes an old version as a new one | Implemented |
| A42 | Public site reads through `'use cache'` loaders tagged `theme/posts/taxonomy/authors`; actions call `updateTag`. A `minute` cache-key argument bounds staleness for scheduled posts (visible within the minute, at most 60s early) | Implemented |
| A43 | Search = MongoDB `$text` over title, excerpt and a plain-text `liveText` copy; Atlas Search can replace it behind `searchPublicPosts` | Implemented |
| A44 | Theme preview = `draftMode` cookie, honoured only for users with `theme.edit` | Implemented |
| A45 | Image storage behind the existing adapter with a new `mongo` driver (objects as documents in Atlas): works on Vercel Hobby with no extra service. S3/R2 stays an option behind the same interface | Implemented |
| A46 | Uploads are Server Actions (FormData) so origin checks, rate limits and permissions come from `defineAction`; hard limit 4 MB (Vercel body limit) | Implemented |
| A47 | Uploaded images are decoded and re-encoded to WebP at ≤3 widths; the original bytes are never stored or served. Format comes from magic bytes, never from name or declared type; SVG is refused | Implemented |
| A48 | Posts reference images by library id (`image` block, `featuredMediaId`); ids are verified on save and usage is derived from `derived.mediaIds`; an image in use cannot be deleted | Implemented |
| A49 | Comments for registered users only; default moderation holds a person's first comment; links over a limit are held; edited comments are re-checked | Implemented |
| A51 | Analytics is cookie-free: the visitor id is a keyed hash of day, IP and UA with a key derived per day, so nothing is stored that identifies a person and ids cannot be linked across days | Implemented |
| A52 | Events are idempotent by client event id (unique index); `article_view` is derived server-side with a per-(session, post, 30 min) id; session counters move only for events that were actually new | Implemented |
| A53 | Dashboards read daily aggregates; days not rolled up (today, or if the daily cron has not run) are computed on demand with the same function, so correctness never depends on cron timing | Implemented |
| A59 | SEO tooling is read-only over public data: structured data, sitemap and the health report use only the live copy and the public-post rule, so unapproved or private content can never be exposed; the sitemap is chunked and indexed from day one | Implemented |
| A60 | Redirect rules are a pure planner (`planRedirect`): chains are collapsed to the final destination, loops and reserved paths are refused, and rows that pointed at a new source are repointed, inside one transaction with an audit entry | Implemented |
| A61 | The link checker is SSRF-guarded and bounded rather than exhaustive: public addresses only, default ports, no redirect following, no body kept, 150 external links per run | Implemented |
| A54 | Unique visitors are reported as "daily unique visitors" (summed per day) instead of an estimated cross-day figure, because ids rotate | Implemented |
| A50 | Autosave from an older version than the saved post is ignored (fixes a late autosave resurrecting the recovery prompt after Save) | Implemented |
