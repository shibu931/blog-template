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
  { "processed": 3, "done": 2, "retried": 1, "dead": 0, "budgetExhausted": false, "scheduledSettled": 0 }
  ```
- After draining, it also settles scheduled posts whose time has passed (`scheduledSettled`), a safety net in case a `posts.publishScheduled` job was never enqueued. Readers see scheduled posts on time regardless (visibility is decided per request).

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
| `setEditorModeAction` | auth | `{ mode: 'simple'\|'advanced' }` | `{ mode }` — the caller's own preference |
| `revokeUserSessionsAction` | `user.manage` | `{ userId }` | `{ revoked: number }` |

### `@/modules/notifications/actions`

| Action | Access | Input | Result |
|---|---|---|---|
| `markNotificationsReadAction` | auth | `{ ids?: ObjectId[] (1–100) }` — omitted = all | `{ updated: number }` (only the caller's own notifications) |

### `@/modules/settings/actions`

| Action | Access | Input | Result |
|---|---|---|---|
| `updateAuthSettingsAction` | `settings.site` | `{ registrationOpen: boolean }` | the saved value; audited as `settings.updated` |
| `updateWorkflowSettingsAction` | `settings.site` | `{ requireReview: boolean, publishOnApprove: boolean }` | the saved value; audited as `settings.updated` |

### `@/modules/posts/actions`

Post access is decided per post by the workflow rules in `src/modules/posts/workflow.ts` (the editor UI uses the same functions to show only working buttons). A post the caller may not read answers `NOT_FOUND` (existence is not disclosed); a readable post in the wrong state answers `FORBIDDEN`.

| Action | Access | Input | Result |
|---|---|---|---|
| `createPostAction` | `post.create` · 30/h | `{ title, subtitle?, slug?, excerpt?, doc? (editor JSON) or body? (plain text), categoryId?, tagIds? (≤20), visibility?, seo?, source? }` | `{ id, version: 0 }` — a draft; creates the caller's author profile on first use; empty slug → derived from the title, made unique |
| `updatePostAction` | auth · 120/min | the same fields + `{ id, baseVersion }` (clears the caller's autosave) | `{ version, status, slug, revisionCreated }`. `CONFLICT` when `baseVersion` is stale. Editing approved/published content returns it to `draft` unless the caller holds `post.publish.any`; the public copy is never changed by a save |
| `transitionPostAction` | auth · 60/min | `{ id, action }` with `action` one of `submit` (note?), `withdraw`, `approve` (note?), `reject` (note, required), `publish`, `schedule` (`scheduledAt`, ≥ 1 min ahead, ≤ 366 days), `unschedule`, `archive`, `unarchive`, `flag` (note, required), `unflag` (note?) | `{ status }`. Allowed actions per role and state: see ARCHITECTURE.md §16.8. Notifies the author on approve, reject, publish, schedule, flag, unflag |
| `addEditorialNoteAction` | auth · 30/min | `{ id, text (≤1000) }` | `null` — author, reviewers and editors of a readable post |
| `deletePostAction` | auth | `{ id }` | `null` — to the trash. `post.delete.any`, or the owner with `post.delete.own` for a never-published draft |
| `restorePostAction` | `post.delete.any` | `{ id }` | `null` — back as a non-public draft |
| `restoreRevisionAction` | `post.revision.restore` · 30/min | `{ id, revisionId, baseVersion }` | as `updatePostAction`; writes a new revision (`restoredFrom`) |
| `autosavePostAction` | auth · 240/min | `{ id, baseVersion, title, subtitle, excerpt, doc }` | `{ savedAt }` — stores the caller's recovery draft; same validation and edit permission as a save; never creates a revision |
| `discardAutosaveAction` | auth | `{ id }` | `{ ok: true }` — deletes the caller's recovery draft |
| `getLatestPostAction` | auth | `{ id }` | `{ version, title, subtitle, excerpt, doc, body }` — the saved state, for resolving a conflict (readable posts only) |
| `searchTagsAction` | auth + (`post.create` or `post.update.any` or `tag.manage`) | `{ q (≤100) }` | `[{ id, name }]` — tag picker, name prefix |
| `searchPostsAction` | `dashboard.access` | `{ q (≤100) }` | `[{ id, title, status }]` (≤ 8) — command palette; same scope as the post list |

### `@/modules/authors/actions`

| Action | Access | Input | Result |
|---|---|---|---|
| `updateOwnAuthorProfileAction` | `post.create` · 30/h | `{ displayName, slug, bio ≤2000, expertise[≤10], socials{website,twitter,github,linkedin,mastodon} }` | `{ slug }` — only the caller's own profile; unique slug (`VALIDATION` on `slug`); audited |
| `updateAuthorAction` | `author.manage` · 60/h | the same + `{ id }` | `{ slug }` — any author |
| `verifyAuthorAction` | `author.verify` · 60/h | `{ id, verified }` | `{ verified }` — idempotent; notifies the author once when verified |

### `@/modules/follows/actions`

| Action | Access | Input | Result |
|---|---|---|---|
| `followAuthorAction` | auth · 60/h | `{ authorId }` | `{ following: true, followerCount }` — idempotent; not yourself (`UNPROCESSABLE`), unknown or suspended author `NOT_FOUND` |
| `unfollowAuthorAction` | auth · 60/h | `{ authorId }` | `{ following: false }` — idempotent |

### `@/modules/media/actions`
| Action | Access | Notes |
|---|---|---|
| `uploadMediaAction` | `media.upload` | FormData with `file`; JPEG/PNG/WebP/GIF/AVIF ≤ 4 MB; re-encoded to WebP variants; 40 uploads/hour. |
| `listMediaAction` | signed in | Own images, or all with `media.manage.any`; search, unused filter, cursor `before`. Includes usage counts. |
| `updateMediaAction` | owner (`media.manage.own`) or `media.manage.any` | Alt, caption, title, credit, tags. Others get not found. |
| `deleteMediaAction` | same | Refused (conflict) while any post uses the image. |

### `GET /media/[id]/[width]`
Public image bytes (nearest variant), immutable cache, `nosniff`, sandboxed CSP. 404 for unknown or deleted ids.

### `@/modules/reactions/actions`
`setReactionAction({postId, type: like|bookmark, on})` (`reaction.create`, idempotent, public posts only) and `getReactionStateAction({postId})` (public; counts plus the viewer's own state).

### `@/modules/comments/actions`
| Action | Access | Notes |
|---|---|---|
| `createCommentAction` | `comment.create` | Public posts only; held per moderation setting; duplicate submit returns the same comment. |
| `listCommentsAction` | public | Published comments; viewers also see their own held ones. |
| `editCommentAction` / `deleteOwnCommentAction` | author of the comment | Edit window 15 min; edits are re-checked. |
| `moderateCommentAction` / `listModerationAction` | `comment.moderate` | Approve, reject, spam; audited; notifies the commenter. |

Settings: `updateCommentSettingsAction` (`settings.site`): enabled, moderation `first|all|none`, `maxLinks`.

### `@/modules/themes/actions`
| Action | Access | Notes |
|---|---|---|
| `saveThemeDraftAction` | `theme.edit` | Validates the config and category references. |
| `applyThemePresetAction` | `theme.edit` | Replaces the draft with a preset, keeping site name/description. |
| `publishThemeAction` | `theme.publish` | Audited; `updateTag("theme")`. |
| `rollbackThemeAction` | `theme.publish` | Republishes an old version as a new one; audited. |

### `GET /api/theme-preview?mode=on|off`
`on` requires `theme.edit` (otherwise 404); sets Draft Mode and redirects to `/`. `off` clears it.

### `@/modules/categories/actions`

| Action | Access | Input | Result |
|---|---|---|---|
| `createCategoryAction` | `category.manage` | `{ name, slug?, description?, visibility?, seoTitle?, seoDescription?, parentId? }` | `{ id }` — at most 4 levels; slug unique among siblings |
| `updateCategoryAction` | `category.manage` | the same fields + `{ id }` (no `parentId`) | `{ id, path }` — descendants' paths follow |
| `moveCategoryAction` | `category.manage` | `{ id, parentId: ObjectId \| null }` | `{ id, path }` — `UNPROCESSABLE` for a cycle or excess depth |
| `reorderCategoryAction` | `category.manage` | `{ id, direction: "up" \| "down" }` | `null` |
| `deleteCategoryAction` | `category.manage` | `{ id, reassignTo: ObjectId \| null }` | `{ moved }` — moves its posts (trashed included) then deletes, in one transaction; refused while it has subcategories |

### `@/modules/tags/actions`

| Action | Access | Input | Result |
|---|---|---|---|
| `createTagAction` | `tag.manage` | `{ name, slug?, description? }` | `{ id, name }` — names unique regardless of case |
| `updateTagAction` | `tag.manage` | the same + `{ id }` | `{ id, name }` |
| `deleteTagAction` | `tag.manage` | `{ id }` | `{ affected }` — removed from every post in the same transaction |

## Pages (auth)

| Path | Notes |
|---|---|
| `/sign-in`, `/sign-up` | Redirect to `/account` when already signed in. `?next=` honoured for same-site paths. Sign-up hidden when registration is closed. |
| `/reset-password?token=…` | Validates the token before showing the form. `Referrer-Policy: no-referrer`. |
| `/account/author`, `/account/preferences`, `/account/following` | Own author profile (roles with `post.create`), editor preference, followed authors with unfollow. |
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
| `/admin/posts` | `post.read.own` (own posts) or `post.read.any` / `post.update.any` / `post.publish.any` (all) | Status tabs with counts (`status`; `pending_review` is the review queue), `view=mine`, `view=trash` (`post.delete.any`), `category` (includes subcategories), `author`, `q` (title contains); sort `updatedAt` / `createdAt` / `title`. |
| `/admin/posts/new` | `post.create` | New draft. |
| `/admin/posts/[id]` | readable post (else 404) | Editor (read-only with the reason when it can't be edited), status panel with the allowed workflow actions, editorial notes, trash/restore. |
| `/admin/posts/[id]/revisions` | readable post | History, side-by-side field changes and word-level body diff (`?from=&to=` revision ids), restore with `post.revision.restore`. |
| `/admin/authors` | `author.manage` | Search (`q`), `verified` (`yes`/`no`); sort name / joined / followers. |
| `/admin/authors/[id]` | `author.manage` | Edit any profile; verify with `author.verify`; post figures when the viewer may read them. |
| `/admin/author` | `post.create` | "My writing": real counts by status, words, latest publication, followers, recent posts. Views arrive with analytics (Phase 9). |
| `/admin/categories` | `category.manage` | Tree: create, edit, add subcategory, move, reorder, delete with post reassignment. |
| `/admin/tags` | `tag.manage` | Search, sort by posts or creation date, create, edit, delete. |
| `/admin/settings` (workflow card) | `settings.site` | Require review; publish on approval. |

The Overview shows post counts (published, pending review, scheduled, drafts) to anyone who can read posts, scoped like the post list.

## Moderation (Phase 10)

| Action / page | Access | Notes |
|---|---|---|
| `createReportAction` | `report.create` | `{subjectType: post|comment, subjectId, reason, details?}`; public targets only; own content refused; a repeat report is a no-op (`created: false`); 20/hour. |
| `listQueueAction` | `moderation.queue` | `{queue: duplicates|spam|reports, status: open|closed, cursor?}`; items carry signals and (for duplicates) the matched content. |
| `listSuspiciousAccountsAction` | `moderation.queue` | Accounts with ≥ 3 and ≥ 50 % rejected/spam comments in 30 days (names only, no email). |
| `resolveItemAction` | `moderation.decide` | `{id, decision: dismiss|false_positive|resolve|escalate, note?}`; 409 when already handled. |
| `markCommentSpamAction` | `moderation.decide` + `comment.moderate` | Marks the comment as spam and closes its items. |
| `updateModerationSettingsAction` | `moderation.rules.manage` | Thresholds (high must exceed medium), similarity, thin-content words, extra phrases. |
| `/admin/moderation`, `/admin/moderation/rules` | `moderation.queue`; rules: `moderation.rules.manage` | Others get the 404 page. |
| Job `moderation.analyzePost` | internal | `{postId}`; idempotent. |

## SEO and redirects (Phase 11)

| Endpoint / action | Access | Notes |
|---|---|---|
| `GET /sitemap.xml` | public | Sitemap index; one entry per chunk. |
| `GET /sitemaps/{n}.xml` | public | Chunk 0: home, article index, categories and authors with public posts. 1..n: crawlable articles (public, not noindex, published). Out-of-range or malformed chunk: 404. Cached 1 h at the CDN. |
| `GET /robots.txt` | public | Always disallows `/admin`, `/account`, `/api`, `/sign-in`, `/sign-up`, `/search`; plus the configured paths; everything when indexing is off. |
| `saveRedirectAction` | `redirect.manage` | `{id?, from, to, type: 301|302, enabled}`; loops refused, chains collapsed, reserved paths refused, duplicate source 409. Audited. |
| `deleteRedirectAction`, `listRedirectsAction` | `redirect.manage` | |
| `getHealthReportAction`, `listBrokenLinksAction` | `seo.manage` | Per-article issues with codes, severity, score; link suggestions for articles nobody links to. |
| `requestLinkCheckAction` | `seo.manage` | Queues `seo.checkLinks` (deduplicated); 10/hour. |
| `updateSeoSettingsAction` | `seo.manage` | `{allowIndexing, extraDisallow[], sameAs[]}`. |
| Job `seo.checkLinks` | internal | Idempotent; replaces the previous results. |
| Any unowned address (catch-all) | public | Resolves enabled redirects and counts the hit; otherwise 404. |

## Story Importer

Every action needs `importer.manage`, held only by the Super Admin; the service checks it again. Admins, moderators, authors and signed-out users get `FORBIDDEN`/`UNAUTHENTICATED` and nothing is fetched or stored.

| Action / page | Notes |
|---|---|
| `detectSourceAction` | `{url}` → the address that would be fetched, the original site and the matching profile; no network. 300/hour. |
| `runImportAction` | `{url, options{mode: auto\|profile\|readability\|generic, sourceId?, extractMetadata, detectDuplicates, detectMultipart, integrityChecks}, refresh}`; fetches exactly one page (never other parts or another snapshot), extracts, checks duplicates and stores a review record. Never creates a post. Wayback: 15 fetches/min shared; live sites: 10/min per domain and only for profiles with `allowLive`. 60/hour. |
| `retryImportAction` | `{id}`; refetches and re-extracts. 60/hour. |
| `getImportAction`, `listImportsAction` | `{id}`; `{status?, page?}`. |
| `listSourcesAction`, `saveSourceAction`, `deleteSourceAction` | Source profiles; selectors are validated; one profile per domain (409). Audited. |
| `createDraftAction` | `{id, title, categoryId?, tags[≤20 names], attribution, series{title, part}}`; only for `extracted` imports, once (409 otherwise). Creates a **draft** through the normal post service with the text exactly as extracted; tags are reused by name or created. Audited. 60/hour. |
| `setRightsAction` | `{id, status, holder, reference, scope, notes}`; `permission_verified`/`licensed` need holder and reference, `public_domain_verified` a reference. Updates the draft's publish permission in the same transaction; a scheduled draft whose rights are withdrawn is unscheduled (`unscheduled: true`); a public one is reported (`livePublic: true`) and left for the Super Admin to archive. Audited with before/after. 120/hour. |
| `/admin/importer`, `/admin/importer/history`, `/admin/importer/sources`, `/admin/importer/[id]`, `/admin/importer/[id]/compare` | Super Admin only; everyone else gets the 404 page and no nav entry or breadcrumb names. |
| `/admin/posts/[id]/preview` | Anyone who can open the post in the editor: the working copy in the public article template and site theme; no comments, analytics or site chrome; `noindex`. |

Publishing guard (posts): `publish`, `schedule`, approve-with-publish and republish return `UNPROCESSABLE` for a post drafted from an import while its rights status is not `permission_verified`, `licensed` or `public_domain_verified`.

## Analytics (Phase 9)

| Endpoint | Access | Notes |
|---|---|---|
| `GET /t.js` | public | The tracker script (about 2 KB). Silent under Do Not Track / Global Privacy Control. |
| `POST /api/collect` | public | `{v:1, sid, events:[{id,type,path,…}]}`, ≤ 20 events, ≤ 16 KB, `text/plain` or JSON. 204 always for valid input (dropped traffic too), 400 invalid JSON/shape, 413 too large, 429 rate limited. |
| `GET /api/export/analytics?report=posts|daily|channels|referrers|campaigns|countries&from&to` | `analytics.site` | CSV, formula-safe, 20/hour. |
| `getRealtimeAction` | `analytics.site` | Last 30 minutes. |
| `/admin/analytics`, `/admin/analytics/posts/[id]` | `analytics.site`; post pages: `analytics.post.any` or own posts with `analytics.post.own` | Range via `from`/`to` (UTC days). |
| `/admin/author` (traffic section) | `analytics.author.own` | Own readers and top posts. |

Settings: `updateAnalyticsSettingsAction` (`settings.site`): `enabled`.

## Pages (dashboard, Phase 8)

| Path | Permission | Notes |
|---|---|---|
| `/admin/media` | `media.manage.own` or `.any` | Library: upload, search, unused filter, details, delete. |
| `/admin/comments` | `comment.moderate` | Review queue with status tabs. |
| `/account/bookmarks`, `/account/comments` | signed in | The user's saved posts and written comments. |

## Pages (public)

| Path | Notes |
|---|---|
| `/` | Themed home page: sections (hero, latest, category feed, popular categories, featured authors) from the published theme. |
| `/content` | All public posts, newest first, keyset pagination (`?before=`). |
| `/category/[...path]`, `/tag/[slug]`, `/author/[slug]` | Listings; unknown or hidden scopes are not found. Author pages show only the public author DTO. |
| `/search?q=` | Text search over live copies (title, excerpt, body). Results are `noindex`. |
| `/content/[slug]` | The published (`live`) copy only. A former slug redirects (permanent) to the current URL. `members` posts show their excerpt and a sign-in prompt to guests. `noindex` for unlisted/members posts or when the post asks for it; canonical URL from SEO settings. Rendered per request for now: a missing post is a streamed not-found page (HTTP 200 + `noindex`) and redirects are streamed — see DEVELOPMENT_PROGRESS.md "Known limitations". |

## Background jobs (internal)

Not HTTP, but part of the platform's contract. Defined in [src/server/jobs](src/server/jobs).

| Job | Payload | Phase |
|---|---|---|
| `posts.publishScheduled` | `{ postId }` | 4 — enqueued (after commit) when a post is scheduled, `runAt` = the scheduled time, `dedupeKey` = `posts.publishScheduled:<postId>:<time>`. Marks the post `published` and notifies the author. Idempotent; the post is already public from its scheduled time whether or not this has run. |

Jobs are at-least-once: handlers must be idempotent. Failed jobs retry with exponential backoff (30 s → 1 h cap) up to `maxAttempts` (default 5), then become `dead`. Finished jobs are kept 7 days.
