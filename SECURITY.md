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

### Phase 4 — Content core

| Area | Control | Where | Tested |
|---|---|---|---|
| Post access | Every post operation loads the post and decides with pure workflow rules (`canReadPost`, `canEditContent`, `allowedActions`, `canDeletePost`…) from ownership, status and permissions. A post the caller may not read answers `NOT_FOUND`, so other authors' drafts are not even confirmed to exist. Admin lists, counts and the command-palette search are scoped in the query (`authorId` for authors) and filters cannot widen the scope. | `src/modules/posts/{workflow,service,queries}.ts` | unit (every transition per role) + integration + e2e (spec 1) |
| Public exposure | Public code reads only the `live` copy through one filter: public copy exists, its time has come, not archived/flagged, not in the trash. Drafts, pending edits, editorial notes and revisions are never selected by public queries. | `src/modules/posts/public.ts` | integration (spec 3, 4, 9) + e2e |
| Workflow integrity | Transitions run in transactions with a status precondition (`updateOne({_id, status})`), so two concurrent decisions cannot both apply; editor saves carry `baseVersion` and fail with `CONFLICT` instead of overwriting. Reviewers cannot approve their own posts. | `src/modules/posts/service.ts` | integration |
| Content validation | The body is stored as a document whose schema allows only known node types and attributes; links must be `http(s)`, `mailto` or same-site paths (`javascript:`, `data:` and protocol-relative URLs are rejected). Public rendering maps nodes to React elements (no HTML strings); external links get `rel="noopener noreferrer nofollow ugc"`. | `src/editor/document.ts`, `src/editor/render.tsx` | unit |
| Audit & history | Create, update (changed fields), every transition, notes, trash/restore, revision restore, and category/tag changes are audited in the same transaction. Revisions are append-only; restore adds a revision. | `src/modules/posts`, `categories`, `tags` | integration |
| Taxonomy integrity | Category moves reject cycles and excess depth; deletes refuse while subcategories exist and move posts atomically; tag deletes unlink posts atomically. | `src/modules/categories/{service,actions}.ts`, `src/modules/tags/actions.ts` | integration |
| Slugs & redirects | Slugs validated (`[a-z0-9-]`, ≤ 80); a slug used by another post's working or public copy, or by a redirect to another post, cannot be taken; redirects are kept free of chains and loops. | `src/modules/posts/service.ts`, `src/modules/redirects` | integration |
| Notifications | Workflow notifications go to the post's author only, never to the actor themself; links are same-site paths. | `notifyAuthor` | integration |

### Phase 5 — Rich text editor

| Area | Control | Where | Tested |
|---|---|---|---|
| Document validation | Every client-supplied document passes `prepareDocument`: canonical normalization, strict Zod schema (closed node, mark and attribute set; unknown nodes, attributes and extra keys are rejected), ProseMirror schema check, size limits. The server never trusts the editor. | `src/editor/{document,validate}.ts` | unit + integration |
| Custom HTML | `htmlBlock` content is sanitized with a strict `sanitize-html` allowlist (text, list and table elements; only `href`/`title`/`rel` on links; http, https and mailto only; no scripts, styles, event handlers, `javascript:`/`data:` URLs, iframes or forms; links forced to `rel="noopener noreferrer nofollow ugc"`). New or changed blocks need `post.htmlBlock` (checked on the server); it is re-sanitized at render. This is the only `dangerouslySetInnerHTML` in the app. | `src/editor/{sanitize,validate,render}.ts(x)` | unit (18-payload XSS corpus) + integration |
| Embeds | Stored as provider + id validated per provider (never a URL or markup); look-alike hosts are rejected when parsing a pasted link. Rendered as a click-to-load facade, so a page view contacts no third party. `frame-src` is limited to `https://www.youtube-nocookie.com` and `https://player.vimeo.com`, in the baseline and strict CSP; the frame is sandboxed. | `src/editor/embed*.ts(x)`, `src/lib/csp.ts` | unit |
| Code highlighting | Done on the server as token data rendered to React spans; no HTML injection. Only an allowlisted set of languages is loaded. | `src/editor/highlight.ts` | e2e (no CSP violations) |
| Autosave drafts | One per (post, user), same validation and permission checks as a save (`canEditContent`, readable post), never public, visible only to its owner; 30-day expiry. Other users get `NOT_FOUND`. | `src/modules/posts/service.ts` | integration |
| Editor preference | `setEditorModeAction` changes only the caller's own `preferences.editorMode`. | `src/modules/users` | e2e |

### Phase 6 — Authors & users

| Area | Control | Where | Tested |
|---|---|---|---|
| Profile ownership | An author can change only their own profile (`userId` from the session, never from input); editing another author needs `author.manage`, verification needs `author.verify`. Verification and status are not part of the self-edit schema, so a client cannot send them. | `src/modules/authors/service.ts` | integration |
| Profile input | Display name, bio, topics and links are length-limited; links must be http(s) URLs; slugs are unique (concurrent duplicates map to a field error). Text is rendered by React (escaped). Every change is audited in the same transaction. | `src/modules/authors/schemas.ts` | integration |
| Author figures | Post figures are returned only to the author themself or to roles that read any post / any author's analytics; others get `NOT_FOUND`. The admin author list, detail and edits re-check `author.manage` in the query/service, not only in the page. | `src/modules/posts/queries.ts`, `authors/queries.ts` | integration + e2e |
| Following | Users follow only active authors, never themselves; follow and unfollow are idempotent and keep `followerCount` exact under concurrency (count changes with the row, in one transaction). A user lists and removes only their own follows. | `src/modules/follows` | integration |

### Phase 7 — Public website & themes

| Area | Control | Where | Tested |
|---|---|---|---|
| Theme input | Zod-validated JSON only: hex colours, enums, bounded lengths, links must be same-site paths or http(s). No custom CSS, HTML or JS, so a theme cannot inject script. Category references are checked on save. | `src/modules/themes/schemas.ts` | unit |
| Theme permissions | Edit needs `theme.edit`, publish/rollback `theme.publish`, checked in the service and actions; publish and rollback are audited. A corrupt stored theme falls back to the default preset. | `themes/service.ts` | integration |
| Preview | Draft theme shown only with Draft Mode on AND `theme.edit`; anonymous `mode=on` returns 404. | `api/theme-preview`, `site-frame.tsx` | e2e |
| Public data | Only `live` copies of published, public/listed posts; unapproved, scheduled-in-future, deleted and archived posts are excluded. Author pages use a DTO without `userId`/status; inactive authors are hidden. | `posts/public.ts`, `authors/service.ts` | integration |
| Search | `$text` over live copies only; the query is length-limited and never interpolated into a pipeline. | `posts/public.ts` | integration |
| SEO rules | `noindex` for unlisted/members posts, posts that ask for it, search results and not-found pages; canonical and OG metadata built from live data. | `src/lib/seo.ts` | unit |
| Cache | Cached loaders hold only public data; members-only bodies are rendered only to signed-in readers. Tag expiry on every mutating action. | `src/site/data.ts` | integration |

### Phase 8 — Media & engagement

| Area | Control | Where | Tested |
|---|---|---|---|
| Upload validation | Format from magic bytes (not name or declared type); must decode with sharp; ≤ 4 MB; ≤ 40 megapixels (decompression bombs refused); SVG, HTML and other types refused. | `media/processing.ts` | integration |
| Stored content | Only re-encoded WebP derived from the pixels is kept: EXIF/GPS and any appended payload are dropped; original bytes are never stored or served. Names are labels only (path parts and control characters removed); storage keys are generated. | `processing.ts`, `service.ts` | integration |
| Upload endpoint | A Server Action: origin check, 40/hour rate limit, `media.upload` permission, same-origin only. | `media/actions.ts` | integration + e2e |
| Library access | Owners see/edit only their images; library managers all; others get not found. Deleting is refused while a post uses the image. | `media/service.ts` | integration |
| Delivery | `nosniff`, `default-src 'none'; sandbox`, immutable cache; ids validated before any lookup. | `app/media/[id]/[width]` | e2e |
| Posts → images | Posts hold ids, not URLs; ids are checked against the library on save; `image` attrs are strict (no `src`). | `editor/document.ts`, `posts/service.ts` | unit + integration |
| Reactions | Need sign-in and `reaction.create`; only public posts; idempotent; users only touch their own rows. | `reactions/service.ts` | integration |
| Comments | Registered users only; plain text rendered by React (escaped); length and control characters cleaned; first-comment and link holds; moderation needs `comment.moderate`, audited; held, rejected and spam comments never reach the public list; duplicate submit collapses; own-edit window and re-check. | `comments/service.ts` | integration + e2e |
| Autosave | An autosave older than the saved post is ignored. | `posts/service.ts` | integration |

### Phase 9 — Analytics

| Area | Control | Where | Tested |
|---|---|---|---|
| Privacy | No cookies; the visitor id is a keyed hash of day + IP + UA with a per-day key; IP and UA are never stored; query strings are dropped from paths (only `utm_*` on arrival); no user ids; DNT and GPC are honoured by the script and the server. | `classify.ts`, `collect.ts`, `app/api/collect` | unit + integration + e2e |
| Input | Strict Zod schema (closed event set, bounded strings, ≤ 20 events, ≤ 16 KB); malformed input is 400; foreign origins and bots get a silent 204. | `schemas.ts`, route | unit + e2e |
| Integrity | Post/author/category come from the server's own path lookup of *public* posts, never from the client; comment/like/bookmark events are server-recorded; idempotent by event id. | `collect.ts` | integration |
| Abuse | Per-IP rate limit (hashed key, no raw IP stored); analytics can be switched off. | `app/api/collect`, settings | integration |
| Access | Site, real-time, export: `analytics.site`; post reports: any, or own with `analytics.post.own`; author reports: any, or own. Others get forbidden / not found. CSV cells starting with `= + - @` are neutralised. | `queries.ts`, export route | integration + e2e |
| Retention | Raw events and sessions expire after 180 days (TTL index). | `model.ts` | — |

### Known limitations (tracked)

- **Public-page CSP allows `'unsafe-inline'` scripts**, because nonces force dynamic rendering of cached pages. Mitigation: public pages never render unsanitized HTML (Phase 5/7). `/admin` and `/account` have the strict nonce CSP (Phase 3).
- **Styles allow `'unsafe-inline'` everywhere**: Radix/shadcn set inline `style` attributes and sonner injects a `<style>` element; a nonce cannot cover style attributes. Scripts are what the nonce protects; style injection is far less dangerous.
- **Client IP comes from `x-forwarded-for`** (first entry), as Vercel's edge sets it. Per-IP rate limits, lockouts and IP hashes rely on it. Self-hosting requires a reverse proxy that overwrites (not appends to) this header; without one, clients can forge it to evade per-IP limits. Per-identifier lockout still applies.
- **Sign-up reveals whether an email/username is taken** (unavoidable without email verification); mitigated by per-IP sign-up rate limits.
- **Role permission changes take up to 30 s** to reach other server instances (in-process role cache).
- **Public post pages render per request (Phase 4 interim):** with Cache Components, a not-found or redirect decided while rendering is streamed after a `200` status (Next adds `noindex` to the not-found page; redirects are performed by the client). Crawlers may report soft 404s. Fixed in Phase 7 by on-demand prerendering of cached post pages (or a proxy lookup) so these become real `404`/`308` responses.
- **Members-only posts** hide the body from guests on the page, but members-only is a presentation rule until member features (Phase 12): there is no paywall-grade protection of the stored content beyond that.
- **No email verification / OTP** by product decision (ARCHITECTURE.md §16.2). Consequences: email addresses are unverified; there is no email-based password reset (admin-issued single-use reset links instead); sign-up abuse is limited by rate limits and bot checks, not email confirmation.

## Rules for contributors

1. Every Server Action goes through `defineAction` (Phase 2) — never write a bare `'use server'` mutation.
2. Parse every external input with Zod into primitives before it reaches a query. Never pass request objects, or user-controlled keys, into Mongoose filters, projections or sort.
3. Never return Mongoose documents to the client; map to a DTO for the audience.
4. Never log request bodies, tokens or passwords; add new sensitive field names to the logger's redact list.
5. Never render user HTML except through the sanitizer (Phase 5). Post content is rendered from the validated document by `src/editor/render.tsx`, never with `dangerouslySetInnerHTML`.
6. Outbound HTTP to user-supplied URLs must go through an SSRF-safe helper: `importer/fetch/safe-fetch.ts` (connect-time DNS check) or `server/ssrf.ts` (Phase 11 link checker).
7. Public code reads posts only through `src/modules/posts/public.ts` (`publicPostFilter`); never query `posts` for readers directly.

### Story Importer

| Area | Control | Where | Tested |
|---|---|---|---|
| Access | `importer.manage` is Super Admin only (excluded from Admin by `SUPER_ADMIN_ONLY`); checked by every action and again by every service function; pages 404 for everyone else and the section is hidden from their navigation and breadcrumbs. | `rbac/permissions.ts`, `importer/service.ts`, pages | unit + integration + e2e |
| SSRF | Every request (and every redirect hop) is re-validated: http(s) only, default ports, no credentials, no IP literals; DNS answers are checked **at connect time** (blocked private, loopback, link-local/metadata, CGNAT, multicast and mapped addresses), closing the DNS-rebinding gap of the Phase 11 checker. Wayback fetches are limited to `web.archive.org`; live fetches to domains with a profile that allows them. | `fetch/safe-fetch.ts`, `adapters/` | unit (mock transport + real socket refusal) |
| Resource limits | 5 MB body cap while streaming, 20 s deadline (25 s for the archive), ≤ 5 redirects, HTML/JSON content types only; shared Wayback rate limit, per-domain live limit, per-user action limits. Extraction collapses wrapper chains and skips Readability on very deep trees, so hostile pages (5 000 levels, 20 000 elements, 500 KB attributes, one 12 000-word paragraph) finish in seconds. | `safe-fetch.ts`, `extract/clean.ts`, `pipeline.ts` | unit |
| Untrusted HTML | Pages are parsed with linkedom (no script execution, no network); only text and basic marks become a closed-schema document that passes `prepareDocument`; scripts, styles, frames, forms, images and event handlers never reach a post. Raw HTML is stored compressed for the record and never rendered. | `extract/`, `editor/validate.ts` | unit |
| No silent choices | A different snapshot, an archived redirect, a missing capture or a "for sale" page is reported for the Super Admin to choose; other parts are listed, never fetched. | `adapters/wayback.ts`, `service.ts` | unit + integration |
| Rights | A post drafted from an import cannot be published, scheduled or republished until its rights are verified; the check sits in `makeLive`, the single path to a public copy. Verified statuses require evidence; who verified and when is recorded; withdrawing rights unschedules a scheduled draft and flags a public one. Every change is audited. | `posts/service.ts`, `importer/service.ts` | integration + e2e |
| Integrity | Text is kept verbatim (no rewriting or censoring); the unedited extraction is stored separately and compared with the draft; one draft per import (claim lock, released on failure). | `service.ts` | integration |

Known limitation: raw pages and extractions are kept indefinitely (the record is the provenance); on the Atlas free tier this counts against the 512 MB quota (≈ 0.1–1 MB per import).

### Phase 11 — SEO

| Area | Control | Where | Tested |
|---|---|---|---|
| Exposure | Sitemap, structured data and health data come from the public-post rule or the live copy only; drafts, archived, unlisted, members-only and noindex posts never appear in the sitemap. | `posts/seo.ts` | integration |
| Access | Redirects need `redirect.manage`, SEO tools `seo.manage` (admins only); moderators get 403/404. | `manager.ts`, `service.ts`, pages | integration + e2e |
| SSRF | The link checker only contacts public addresses on ports 80/443 (loopback, private, link-local incl. cloud metadata, CGNAT, multicast and IPv4-mapped IPv6 are blocked), follows no redirects, sends no credentials and stores no body. Limit: DNS is resolved separately from the request. | `server/ssrf.ts`, `linkcheck.ts` | unit |
| Open redirect | Only `redirect.manage` holders create redirects; sources must be on-site paths (never `//host`), targets must be on-site paths or http(s) URLs; reserved prefixes cannot be redirected. | `redirects/rules.ts` | unit + integration |
| Loops | Loops are refused and chains collapsed, so a redirect can never trap a visitor or crawler. | `planRedirect` | unit + integration |
| Output | JSON-LD is serialised with `<` and line separators escaped, so post content cannot close the script tag. | `lib/jsonld.ts` | unit |
| Crawling | `robots.txt` always blocks admin, account, API and auth paths; it is a request to crawlers, not access control (those areas require sign-in regardless). | `app/robots.ts` | e2e |

### Phase 10 — Moderation & quality

| Area | Control | Where | Tested |
|---|---|---|---|
| Authority | Analysis only scores and queues; it never edits, hides, rejects or publishes. Unapproved posts stay non-public whatever the score. | `service.ts` | integration |
| Access | Queue: `moderation.queue`; decisions: `moderation.decide` (comments also `comment.moderate`); rules: `moderation.rules.manage` (moderators cannot change scoring). Authors and readers get 403/404. | `service.ts`, `defineAction`, pages | integration + e2e |
| Privacy of matches | Authors are told only that a similar article exists; the matched article (which may be another author's draft) is shown to moderators only. Reporter names are visible to moderators, never to the reported author. The accounts queue shows display names only. | `service.ts` | integration |
| Integrity | Each decision commits the item change, an insert-only `moderationActions` row and an audit entry together. One open report per user and subject; one open system item per subject and queue (unique partial indexes). | `model.ts`, `service.ts` | integration |
| Abuse of reports | Reporting needs a signed-in user, is rate limited (20/hour), refuses own content and non-public targets, and a high number of independent reports only raises priority. | `createReport` | integration |
| Input | Report text and moderator notes are bounded plain text rendered as text; blocked phrases are bounded (≤ 100 × 60 chars) and matched on normalised words, never as regular expressions. | `shared.ts`, `detectors.ts` | unit |
| Fairness | Scores come with explanations; moderators can mark false positives (suppresses the same item until the content changes); content is never described as machine-written. | `analyzer.ts` | unit |
