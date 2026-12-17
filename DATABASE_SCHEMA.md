# Database Schema — MongoDB / Mongoose

> Status: approved design; collections marked ✅ are implemented (last update: Phase 4). Updated as each phase implements its collections.

Conventions:
- All documents have `_id: ObjectId`, `createdAt`, `updatedAt` (Mongoose timestamps) and `schemaVersion: number` unless noted otherwise.
- `→ coll` = ObjectId reference. `[ ]` = array (bounded unless stated). `TTL` = TTL index.
- Collection names are camelCase as in the spec. Two databases: **content** (default) and **analytics** (marked 🅰).
- Soft delete via `deletedAt` only where restore is a feature (posts, comments, media); otherwise hard delete + audit log.
- Every list query is paginated: **cursor-based** (`(sortKey, _id)` tuple) for large/append-heavy sets, offset only for small admin tables.

---

## 1. Collections

### 1.1 Identity & access

**users** ✅ *implemented (Phase 2)*
| Field | Type | Notes |
|---|---|---|
| email | string | lowercase, unique, **unverified** (D2) |
| username | string | lowercase, unique, `[a-z0-9_]`, reserved names blocked |
| name | string | display name |
| passwordHash | string | Argon2id; `select: false` — only loaded for credential checks |
| roleKey | string → roles.key | |
| status | `active \| suspended` | |
| suspension | { reason, by → users, at, until? }? | timed suspensions lift lazily on next sign-in/request |
| authorId | → authors? | set when the user gets an author profile (Phase 6) |
| preferences | { editorMode: simple\|advanced, colorScheme: system\|light\|dark } | grows per phase, bounded |
| passwordChangedAt, lastLoginAt | Date? | |
Indexes: `{email:1}` unique · `{username:1}` unique · `{roleKey:1, status:1}` · `{createdAt:-1}`
Avatar (`avatarMediaId`) and notification preferences are added with media (Phase 8).

**roles** ✅ — `{ key (unique), name, description, rank 1–100, permissions: Permission[] (catalog enum), isSystem }`
**permissions** ✅ — `{ _id: key, group, label }` — mirror of the code catalog, rewritten by `npm run seed`; read-only at runtime.

**sessions** ✅
`{ userId → users, tokenHash (sha256, unique), expiresAt, lastUsedAt, createdAt, ipPrefix (/24 or /48), userAgent ("Chrome on Windows") }`
Indexes: `{tokenHash:1}` unique · `{userId:1, lastUsedAt:-1}` · `{expiresAt:1}` **TTL 0**
Revocation = document deletion (sign out, revoke, password change/reset, suspension). Sliding expiry: 30 days, extended when < 15 days remain; `lastUsedAt` written at most every 5 minutes.

~~accounts~~ — removed (D2: no OAuth).

**verificationTokens** ✅ — admin/CLI-issued password reset links only (D2): `{ userId, purpose: "password_reset", tokenHash (unique), issuedBy → users | null (CLI), expiresAt (30 min, TTL), usedAt? }` · `{userId:1, purpose:1}`. Issuing a new link deletes earlier unused ones; consumption is an atomic `usedAt: null → now` update.

**loginAttempts** ✅ — `{ identifierHash (HMAC), ipHash (HMAC), userId?, success, reason: ok|bad_credentials|suspended|locked, at }` · `{identifierHash:1, at:-1}` · `{ipHash:1, at:-1}` · TTL 30 d on `at`. No raw emails, usernames or IPs.

**websiteSettings** ✅ (moved up from §1.8; implemented early for `auth.registrationOpen`)
**auditLogs** ✅ (see §1.9; `ipHash` instead of `ipPrefix`)

### 1.2 Authors

**authors** (1:1 public profile of a user; public pages never read `users`) ✅ *implemented (Phases 4 and 6): `userId` (unique), `slug` (unique, from the username), `displayName`, `bio`, `expertise[]` (≤ 10 topics), `socials{website, twitter, github, linkedin, mastodon}` (http(s) URLs), `verified`/`verifiedAt`/`verifiedBy`, `followerCount`, `status`, `joinedAt`. Created on a user's first post and linked through `users.authorId`. Avatar/cover (media, Phase 8), per-author permission overrides and job-maintained stats are not implemented; the author dashboard computes post figures from `posts` on demand, and `followerCount` is kept exact by the follows module in the same transaction as each follow.* Fields below that are marked in the original design but not listed above are still planned.
| Field | Type | Notes |
|---|---|---|
| userId | → users | unique |
| slug | string | unique |
| displayName, bio, expertise[] (≤ 10) | | |
| avatarMediaId, coverMediaId | → media? | |
| social | { website, x, linkedin, github, … } | URL-validated |
| verification | { status: `unverified\|pending\|verified`, by, at } | |
| status | `active \| suspended` | mirrors account status for public visibility |
| permissions overrides | { canPublishDirectly?, canSchedule?, canUseHtmlBlocks? } | per-author workflow overrides |
| stats | { posts, published, drafts, views30d, followers, score, scoreUpdatedAt } | job-maintained |
| joinedAt | Date | |
Indexes: `{userId:1}` unique · `{slug:1}` unique · `{status:1, 'stats.score':-1}` · `{'stats.views30d':-1}`

**follows** ✅ *implemented (Phase 6)* — `{ userId, authorId, createdAt }` · unique `{userId:1, authorId:1}` · `{authorId:1, createdAt:-1}` · `{userId:1, createdAt:-1, _id:-1}`. Following is idempotent; `authors.followerCount` changes only when a row is really inserted or deleted.

### 1.3 Content

**posts** ✅ *implemented (Phase 4)*

The top level is the **working copy** (what editors edit). `live` is the **public copy**, written only by publish/schedule. `status` describes the working copy.

| Field | Type | Notes |
|---|---|---|
| title (≤160), subtitle (≤200), excerpt (≤400) | string | working copy |
| slug | string | unique; lowercase `[a-z0-9-]`, ≤ 80 |
| content | { doc: document JSON, schemaVersion } | working copy; validated by `postDocumentSchema` (`src/editor/document.ts`) |
| text | string | plain text of the body; `select: false` (search, diff, analysis) |
| derived | { wordCount, charCount, readingTimeMin, toc[{id,level,text}], linkCount, externalLinkCount } | computed on every save |
| authorId | → authors | byline and ownership |
| categoryId | → categories? | one category at any depth; "category + subcategories" is resolved at query time from `categories.ancestors` (decision A21: no `categoryPathIds`/snapshots to keep in sync) |
| tagIds | → tags [] (≤ 20) | |
| visibility | `public \| unlisted \| members` | unlisted: by link only, never listed; members: signed-in readers |
| seo | { title ≤70, description ≤160, canonicalUrl, focusKeyword, noindex } | |
| source | { type: `original\|syndicated\|guest\|imported`, url, attribution } | content source info |
| series | { title ≤160, part 1–999? } | multi-part stories; revisioned and copied to `live` |
| contentWarnings | [`sexual_content\|strong_language\|violence\|non_consent\|abuse\|substance_use\|self_harm\|death`] | fixed list, stored in that order; revisioned and copied to `live` |
| provenance | { importId → importRecords, rightsStatus, publishable }? | set only by the Story Importer; while `publishable` is false, publish/schedule/republish are refused |
| status | `draft \| pending_review \| approved \| scheduled \| published \| rejected \| archived \| flagged` | `rejected` is shown as "Changes requested" |
| flaggedFrom | status? | restored when a moderation flag is lifted |
| scheduledAt | Date? | set while `scheduled` |
| firstPublishedAt | Date? | first time the post was public (or scheduled to be) |
| live | { revisionId, slug, title, subtitle, excerpt, content, derived, seo, categoryId, tagIds, visibility, featuredMediaId, series, contentWarnings, publishedAt, updatedAt }? | **the only copy public code reads**; republishing keeps `publishedAt` and sets `updatedAt` |
| headRevisionId, revisionCount | → postRevisions, number | latest revision and its number |
| version | number | optimistic concurrency for saves/restores (`baseVersion`) |
| editorialNotes | [{ by → users, text ≤1000, kind: note\|submit\|approve\|reject\|flag\|unflag, at }] (last 200 kept) | internal, never public |
| lastEditedBy | → users | |
| deletedAt, deletedBy | Date?, → users? | trash (soft delete) |

**Public visibility** (one definition, `publicPostFilter(now)` in `src/modules/posts/public.ts`): `live ≠ null` ∧ `live.publishedAt ≤ now` ∧ `status ∉ {archived, flagged}` ∧ `deletedAt = null`. Lists additionally require `live.visibility = public`.

Indexes:
- `{slug:1}` unique · `{'live.slug':1}` unique partial (string) — public URL lookup
- `{authorId:1, deletedAt:1, updatedAt:-1, _id:-1}` — "my posts"
- `{deletedAt:1, status:1, updatedAt:-1, _id:-1}`, `{deletedAt:1, updatedAt:-1, _id:-1}` — admin lists (keyset pagination)
- `{status:1, 'live.publishedAt':-1}` — public latest
- `{'live.categoryId':1, 'live.publishedAt':-1}`, `{'live.tagIds':1, 'live.publishedAt':-1}` — public category/tag lists
- `{categoryId:1}`, `{tagIds:1}` — counts, reassignment
- `{status:1, scheduledAt:1}` partial `{status:'scheduled'}` — scheduler sweep
- `{'provenance.importId':1}` sparse — posts drafted from an import

Deferred to their phases: featured image and gallery (Phase 8 media), co-authors and author snapshots (Phase 6), moderation and stats sub-documents (Phases 9–10), full-text index (Phase 11 search), richer SEO fields (Phase 11).

**postRevisions** ✅ *implemented (Phase 4)*
`{ postId, number (per post), authorUserId, reason: 'create'|'save'|'restore', restoredFrom?: number, title, subtitle, slug, excerpt, content, text, wordCount, seo, meta{categoryId, tagIds, visibility, series, contentWarnings}, contentHash, createdAt }`
Indexes: `{postId:1, number:-1}` unique.
A revision is written only when something it records changes (the hash of title, subtitle, slug, excerpt, document, SEO, category, tags, visibility, series and content warnings; the last two enter the hash only when set, so older posts hash as before). Workflow events (submit, approve, publish…) are recorded in the audit log and editorial notes, and `posts.live.revisionId` marks the published revision. Restoring writes a **new** revision (`reason: 'restore'`, `restoredFrom`); history is never rewritten or pruned. Content documents use `schemaVersion` 2 (a superset of 1; see ARCHITECTURE.md §16.9). Autosave drafts live in their own collection (`postAutosaves`), not in revisions.

**postAutosaves** ✅ *implemented (Phase 5)*
`{ postId, userId, baseVersion, title, subtitle, excerpt, doc, savedAt }`
Indexes: `{postId:1, userId:1}` unique · `{savedAt:1}` TTL 30 days.
One recovery draft per (post, user), overwritten on each autosave and deleted by a successful save. It is not a revision and is never read by public code.

**categories** ✅ *implemented (Phase 4)*
`{ name ≤60, slug, description ≤1000, parentId?, ancestors: [{_id, slug, name}], path (e.g. "technology/ai"), depth (0–3), order, visibility: 'public'|'hidden', seo{title ≤70, description ≤160}, postCount }`
Indexes: `{path:1}` unique · `{parentId:1, slug:1}` unique · `{parentId:1, order:1}` · `{'ancestors._id':1}`
Invariants (service, in transactions): at most 4 levels; a category cannot move under itself or its subtree; moving/renaming rewrites descendants' `ancestors`/`path`; deleting requires no subcategories, and the delete action first moves its posts (trashed ones included) to a chosen category or to none, in the same transaction. `postCount` = non-deleted posts assigned directly. Images and layout overrides arrive with media (Phase 8) and themes (Phase 7).

**tags** ✅ *implemented (Phase 4)* — `{ name ≤50, nameKey (lowercase, unique), slug (unique), description ≤500, postCount }` · `{postCount:-1, _id:-1}` · `{createdAt:-1, _id:-1}`. Deleting a tag removes it from every post (working and live copies) in the same transaction.

### 1.4 Media

**media**
`{ ownerUserId, kind: 'image'|'document'|'video'|'other', storage: { provider, bucket, key }, originalName, mime, size, checksum (sha256), width?, height?, variants: [{ width, format, key, size }] (≤ 12), alt, caption, title, credit, folderId?, tags[] (≤ 20), status: 'processing'|'ready'|'failed', usageCount, lastUsedAt?, deletedAt? }`
Indexes: `{folderId:1, createdAt:-1}` · `{ownerUserId:1, createdAt:-1}` · `{checksum:1}` (dedupe) · `{kind:1, createdAt:-1}` · text `{originalName, alt, caption, title}` · `{usageCount:1, createdAt:1}` (unused detection)
Usage is derived from `posts.derived.mediaIds` (+ authors, categories, theme) by a job → `usageCount`. No unbounded "usedBy" array.

**media** ✅ *implemented (Phase 8, images only)* — `{ ownerUserId, kind:'image', originalName, mime, size, checksum, width, height, variants[{width,height,key,size,format}], alt, caption, title, credit, tags[], status:'ready', deletedAt }`; indexes `{deletedAt, createdAt, _id}`, `{ownerUserId, deletedAt, createdAt}`, `{ownerUserId, checksum}`, text on name/alt/caption/title. No `usageCount` field: usage is derived on demand from posts.

**storageBlobs** ✅ *(Phase 8, `STORAGE_DRIVER=mongo`)* — `{ key (unique), contentType, size, data }`.

**posts** gained `featuredMediaId` (working and live copies) and `derived.mediaIds` (Phase 8).

**mediaFolders** — *not implemented yet*: `{ name, parentId?, path }` · `{path:1}` unique

### 1.5 Engagement

**comments** ✅ *implemented (Phase 8, registered users; no guest comments, likes or spam score yet; adds `holdReason`, `moderatedBy/At`; depth 0–2)*
`{ postId, authorUserId?, guest?{name, emailHash}, parentId?, rootId?, depth (≤ 3), body (plain text / limited markdown, sanitized), status: 'pending'|'published'|'rejected'|'spam'|'flagged', spamScore?, ipPrefix?, likeCount, replyCount, editedAt?, deletedAt? }`
Indexes: `{postId:1, status:1, rootId:1, createdAt:1}` · `{rootId:1, createdAt:1}` · `{authorUserId:1, createdAt:-1}` · `{status:1, createdAt:-1}` (moderation queue)

**reactions** (likes & bookmarks) ✅ *implemented (Phase 8, `targetType` is `post` only)*
`{ userId, targetType: 'post'|'comment', targetId, type: 'like'|'bookmark', createdAt }`
Indexes: unique `{userId:1, targetType:1, targetId:1, type:1}` · `{targetId:1, type:1}` · `{userId:1, type:1, createdAt:-1}` (my bookmarks)

**subscriptions** (newsletter)
`{ email, userId?, status: 'pending'|'active'|'unsubscribed'|'bounced', confirmTokenHash?, confirmedAt?, source{postId?, path, utm?}, topics: categoryId[] (≤ 50), unsubscribedAt? }`
Indexes: unique `{email:1}` · `{status:1, createdAt:-1}`

### 1.6 Moderation & quality

**spamDetections** (analysis results — posts, comments, accounts)
`{ subjectType: 'post'|'comment'|'user', subjectId, subjectVersion, analyzerVersion, score (0–100), band: 'low'|'medium'|'high', signals: [{ code, detector, severity, weight, explanation, evidence, matches?: [{ postId, similarity, kind }] }] (≤ 50), createdAt }`
Indexes: `{subjectType:1, subjectId:1, createdAt:-1}` · `{band:1, createdAt:-1}`

**contentFingerprints** (one per post, replaced on re-analysis)
`{ postId (unique), exactHash, normHash, titleNormHash, minhashBands: string[32], shingleCount, updatedAt }`
Indexes: `{postId:1}` unique · `{exactHash:1}` · `{normHash:1}` · `{titleNormHash:1}` · `{minhashBands:1}` (multikey LSH)

**contentParagraphs** — `{ postId, hash, idx }` · `{hash:1}` · `{postId:1}` (rebuilt per analysis; boilerplate = hash shared by > N posts)

**moderationReports** (queue items — user reports & system flags)
`{ subjectType: 'post'|'comment'|'user', subjectId, source: 'user'|'system', reporterUserId?, reason: enum, details?, detectionId?, status: 'open'|'in_review'|'resolved'|'dismissed'|'escalated', priority, assigneeUserId?, resolution?, resolvedAt? }`
Indexes: `{status:1, priority:-1, createdAt:1}` · `{subjectType:1, subjectId:1}` · unique partial `{reporterUserId:1, subjectId:1}` where status open (one open report per user per subject)

**moderationActions** (immutable)
`{ subjectType, subjectId, actorUserId, action: 'approve'|'reject'|'request_changes'|'flag'|'suspend'|'restore'|'escalate'|'mark_spam'|'dismiss'|'false_positive', fromStatus, toStatus, reason?, note?, reportId?, createdAt }`
Indexes: `{subjectType:1, subjectId:1, createdAt:-1}` · `{actorUserId:1, createdAt:-1}`

> **As built (Phase 10):** `spamDetections` stores `signals[{code, group, severity, weight, explanation, evidence}]` and `matches[{subjectId, level, similarity}]`. `moderationReports` additionally has `queue` (`duplicates|spam|reports|accounts`), `band`, `score`, `resolvedBy`; open system items are unique per `{subjectType, subjectId, queue}` and open user reports per `{reporterUserId, subjectType, subjectId}` (partial indexes). `moderationActions` holds `action` ∈ dismiss, false_positive, mark_spam, escalate, resolve (post status changes are recorded by the post workflow's audit entries) with `note` and `reportId`; it is only ever inserted.

### 1.7 Analytics 🅰

*Implemented in Phase 9 (simplified):* `analyticsEvents` (as below, plus `browser`, `os`, no `loggedIn`/`isBot`; `eventId` is `<sid>:<clientId>` or `av:…`/`srv:…`), `analyticsSessions` (`conversions` is a count; no first/last-touch split, no `isReturning`), `analyticsAggregates` (grain `day` only; `metrics` also holds `visitors` (that day's unique visitors) and `articleViews`; no HLL sketch). `searchQueries` is not a separate collection: search queries are the `search` dimension. Raw collections expire after 180 days.


**analyticsEvents** 🅰 (raw, write-heavy, read only by jobs + real-time)
`{ eventId (uuid), ts, type, sid, vid, path, postId?, authorId?, categoryId?, props (typed per event, small), source{channel, referrerHost?, utm?}, device{type, browser, os}, geo{country?, region?}, loggedIn: bool, isBot: false }`
Indexes: `{eventId:1}` unique · `{ts:1}` TTL (default 180 d, configurable) · `{ts:-1, type:1}` (rollups/real-time) · `{postId:1, ts:-1}` sparse
No `_id` lookups by app; no updates.

**analyticsSessions** 🅰
`{ sid (unique), vid, startedAt, lastSeenAt, landingPath, exitPath, pageviews, engagedMs, isBounce, isEngaged, isReturning?, channel, referrerHost?, utmFirst?, utmLast?, device, geo, conversions: { signup, comment, like, bookmark, share } }`
Indexes: `{sid:1}` unique · `{startedAt:-1}` · `{vid:1, startedAt:-1}` · TTL on `lastSeenAt` (same retention as events)

**analyticsAggregates** 🅰
`{ grain: 'hour'|'day'|'month', bucketStart, dim, key, metrics: { pageviews, sessions, newSessions, returningSessions, bounces, engagedSessions, engagedMs, scroll25/50/75/100, completions, internalClicks, externalClicks, shares, likes, bookmarks, comments, signups, searches }, uniques?: BinData(HLL) , computedAt }`
Indexes: unique `{grain:1, dim:1, key:1, bucketStart:1}` · `{grain:1, dim:1, bucketStart:1, 'metrics.pageviews':-1}` (top-N per range)
Retention: hourly 30 d (TTL on `expiresAt` set for hour grain only), daily/monthly kept indefinitely (small).

**searchQueries** 🅰 — daily aggregate: `{ day, queryNorm, count, zeroResultCount, clicks }` · unique `{day:1, queryNorm:1}` (no user/session identifiers)

**campaigns** — optional registry: `{ name, utm: { source?, medium?, campaign, term?, content? }, startsAt?, endsAt?, goal?, notes }` · unique `{'utm.campaign':1, 'utm.source':1, 'utm.medium':1}`

### 1.8 SEO, themes, settings

**redirects** ✅ *implemented (Phase 4; slug changes only — manual redirects and hit counting in Phase 11)* — `{ from (normalized path, unique), to (indexed), type: 301|302, source: 'manual'|'slug_change'|'import', hits, lastHitAt?, enabled }`. When a published post's URL changes, `recordMove(old, new)` removes any redirect *from* the new URL, re-points redirects that targeted the old URL (no chains), drops self-loops, then upserts `old → new`. Slugs that a redirect still uses for another post cannot be taken.

**linkChecks** — `{ url, urlHash (unique), lastStatus, lastCheckedAt, error?, foundInPostIds[] (≤ 500) }` · `{lastStatus:1}` — broken-link report.

**themes** ✅ *implemented (Phase 7)* — singleton `{ key: 'site' (unique), draft: ThemeConfig, published: ThemeConfig, version, versions: [{version, config, publishedBy, at}] (newest kept, capped at 20) }`. Rollback publishes an old version as a new version. A separate `themeVersions` collection was not needed.

**posts.liveText** ✅ *(Phase 7)* — plain text of the live body (≤ 60 000 chars, `select: false`), set with `live`, emptied when `live` is cleared. Text index `public_search`: `live.title` ×10, `live.excerpt` ×4, `liveText` ×1, `default_language: none`.

**websiteSettings** — keyed singleton documents, each Zod-typed:
`{ key: 'general'|'workflow'|'seo'|'analytics'|'moderation'|'comments'|'email'|'media'|'modules'|'system', value: {...}, version, updatedBy }` · unique `{key:1}`. `system` editable only with `settings.system`.
Implemented keys: `auth` { registrationOpen } (Phase 2) and `workflow` { requireReview = true, publishOnApprove = false } (Phase 4).

### 1.9 Notifications, audit, jobs, optional

**notifications** ✅ *implemented (Phase 3, in-app only; email delivery in Phase 8)*
`{ userId, type, title (≤140), body? (≤1000), link? (same-site path only), data?, readAt?, emailStatus?: 'pending'|'sent'|'skipped'|'failed' (reserved), createdAt }`
Indexes: `{userId:1, readAt:1, createdAt:-1}` (unread badge) · `{userId:1, createdAt:-1}` (history, keyset pagination) · TTL 180 d on `createdAt`
Current producers: `account.role_changed`, `account.unsuspended`; posts (to the author, never to the actor themself): `post.approved`, `post.rejected`, `post.published` (incl. scheduled publication), `post.scheduled`, `post.flagged`, `post.unflagged`, `post.note`.

**auditLogs** (append-only; no update/delete API)
`{ at, actorUserId?, actorRole?, action (e.g. 'post.published'), targetType, targetId?, changes?: { field: [before, after] } (sensitive fields redacted), ipPrefix?, requestId, meta? }`
Indexes: `{at:-1}` · `{targetType:1, targetId:1, at:-1}` · `{actorUserId:1, at:-1}` · `{action:1, at:-1}` · optional TTL (retention setting, default off)

**jobs** (queue)
`{ name, payload, status: 'queued'|'running'|'done'|'failed'|'dead', runAt, attempts, maxAttempts, lockedBy?, lockedUntil?, lastError?, dedupeKey?, result? }`
Indexes: `{status:1, runAt:1}` · unique partial `{dedupeKey:1}` (status queued/running) · TTL on `finishedAt` (7 d)

**jobState** — `{ key (unique), watermark, data }` (rollup watermarks, cron last-run)

**rateLimits** — `{ key (unique), count, resetAt }` · TTL on `resetAt` (Mongo rate-limit adapter)

**transactions** (optional UTR module; disabled by default)
`{ utr (unique), status: 'initiated'|'pending'|'completed'|'failed'|'reversed', userId?, authorId?, amount, currency, purpose, occurredAt, history: [{status, at, by, note}] (≤ 50) }` · `{utr:1}` unique · `{authorId:1, occurredAt:-1}` · `{userId:1, occurredAt:-1}`

---

## 2. Entity relationship diagram

```mermaid
erDiagram
    ROLES ||--o{ USERS : "roleKey"
    ROLES }o--o{ PERMISSIONS : "grants"
    USERS ||--o{ SESSIONS : has
    USERS ||--o{ VERIFICATION_TOKENS : has
    USERS ||--o| AUTHORS : "public profile"
    USERS ||--o{ FOLLOWS : follows
    AUTHORS ||--o{ FOLLOWS : "followed by"
    AUTHORS ||--o{ POSTS : writes
    CATEGORIES ||--o{ CATEGORIES : "parent of"
    CATEGORIES ||--o{ POSTS : classifies
    TAGS }o--o{ POSTS : "tagIds"
    POSTS ||--o{ POST_REVISIONS : "history"
    POSTS ||--o{ COMMENTS : has
    COMMENTS ||--o{ COMMENTS : "replies"
    USERS ||--o{ COMMENTS : writes
    USERS ||--o{ REACTIONS : "like/bookmark"
    POSTS ||--o{ REACTIONS : receives
    MEDIA }o--o{ POSTS : "featured / inline (derived.mediaIds)"
    MEDIA_FOLDERS ||--o{ MEDIA : contains
    USERS ||--o{ MEDIA : uploads
    POSTS ||--o| CONTENT_FINGERPRINTS : "dup index"
    POSTS ||--o{ CONTENT_PARAGRAPHS : "paragraph hashes"
    POSTS ||--o{ SPAM_DETECTIONS : analyzed
    COMMENTS ||--o{ SPAM_DETECTIONS : analyzed
    SPAM_DETECTIONS ||--o| MODERATION_REPORTS : raises
    USERS ||--o{ MODERATION_REPORTS : reports
    MODERATION_REPORTS ||--o{ MODERATION_ACTIONS : "resolved by"
    USERS ||--o{ MODERATION_ACTIONS : performs
    USERS ||--o{ NOTIFICATIONS : receives
    USERS ||--o{ AUDIT_LOGS : "actor"
    USERS |o--o{ SUBSCRIPTIONS : "newsletter"
    POSTS ||--o{ REDIRECTS : "old slugs"
    THEMES ||--o{ THEME_VERSIONS : versions
    ANALYTICS_SESSIONS ||--o{ ANALYTICS_EVENTS : contains
    POSTS ||..o{ ANALYTICS_EVENTS : "postId (soft ref)"
    CAMPAIGNS ||..o{ ANALYTICS_SESSIONS : "utm match (soft)"
    ANALYTICS_EVENTS ||..o{ ANALYTICS_AGGREGATES : "rolled up"
    USERS |o--o{ TRANSACTIONS : "optional UTR"
    AUTHORS |o--o{ TRANSACTIONS : "optional UTR"
```

Dotted lines = soft references across the analytics database boundary (no joins at request time; ids are resolved to names when rendering reports, in one batched `$in` query per page).

---

## 3. Key aggregation pipelines (sketches)

**Hourly rollup, dimension `post`** (run per closed hour window, idempotent):
```js
db.analyticsEvents.aggregate([
  { $match: { ts: { $gte: H, $lt: H1 }, postId: { $ne: null } } },
  { $group: { _id: '$postId',
      pageviews:   { $sum: { $cond: [{ $eq: ['$type','article_view'] }, 1, 0] } },
      completions: { $sum: { $cond: [{ $eq: ['$type','article_complete'] }, 1, 0] } },
      engagedMs:   { $sum: { $ifNull: ['$props.activeMs', 0] } },
      vids:        { $addToSet: '$vid' } } },          // → HLL built in app code, set discarded
  // app step: build HLL from vids, then bulk upsert with replace semantics on
  // { grain:'hour', dim:'post', key:_id, bucketStart:H }
]);
```
For very large hours, the `vids` set is replaced by a `$group` on `{postId, vid}` streamed with a cursor into the HLL builder.

**Dashboard: top posts for a date range** — reads `analyticsAggregates {grain:'day', dim:'post', bucketStart in range}` → `$group` by key → `$sort` → `$limit 20` → titles resolved with one `$in` query on `posts`.

**Public latest posts (cursor pagination):**
`find({ status:'published', visibility:'public', 'live.publishedAt': { $lt: cursor.at } } or tie-break on _id).sort({'live.publishedAt':-1, _id:-1}).limit(n+1).project(cardFields)` — covered by `{status:1,'live.publishedAt':-1}`; author/category come from snapshots (no `$lookup`, no N+1).

---

## 4. Migration & seed strategy

- `migrations/NNNN-name.ts` with `up()` (idempotent) tracked in a `_migrations` collection; run via `npm run migrate` on deploy before the web tier starts.
- `npm run seed` — idempotent: permission catalog, system roles, default settings, theme presets, default categories (optional flag). No content and no analytics.
- `npm run create-super-admin` — interactive/env-driven, only if no super admin exists.
- `npm run seed:demo` — dev only (refuses in production): sample authors/posts and clearly synthetic analytics for UI development.
- Index creation: `autoIndex` off in production; `npm run sync-indexes` (Mongoose `syncIndexes`) runs in the deploy pipeline.

## Phase 11 additions

- `seoLinkChecks` (content DB): `{url (unique), kind: internal|external|run, ok, status, detail, postIds[], checkedAt}`; one row per link found in live posts, replaced on each run; the single `run` row (`url: "__run__"`) records the last finish time.
- `redirects`: unchanged schema; `source: "manual"` rows are created by the manager, `hits` and `lastHitAt` are now maintained on every resolved visit.
- `websiteSettings` key `seo`: `{allowIndexing, extraDisallow[], sameAs[]}`.

## Story Importer additions

- `importSources` (content DB): `{name ≤80, domain (unique, lowercase, no www), allowLive, contentSelectors[≤20], removeSelectors[≤20], titleSelector, authorSelector, dateSelector, categorySelector, tagSelector, rightsHolder, permissionReference, permissionScope, notes}`. One profile per site; archived copies of the domain use it too. Live fetching needs `allowLive`.
- `importRecords` (content DB): one row per import attempt. `{submittedUrl, normalizedUrl, source{kind: wayback|live, fetchUrl, originalUrl, originalHost, snapshotTimestamp, snapshotUrl, sourceId, sourceName}, status: extracted|drafted|needs_choice|failed, chain[], finalUrl, httpStatus, pageKind, method, confidence, metadata{title, subtitle, author, category, subcategory, tags[], publishedAt, description, seriesTitle, partNumber, previousUrl, nextUrl, relatedUrls[]}, stats{words, paragraphs, readingTimeMin}, warnings[{code, message}], duplicates[{level, postId?, importId?, title, similarity}], alternatives[{url, timestamp}], options, error, errorCode, htmlHash, textHash, fetchedAt, hasRaw, postId?, draftingAt?, rights{status: unverified|permission_verified|licensed|public_domain_verified|disputed|rejected, holder, reference, scope, notes, verifiedBy?, verifiedAt?}, attempts, importedBy}`.
  Indexes: `{createdAt:-1}` · `{normalizedUrl:1, createdAt:-1}` · `{'source.snapshotUrl':1, fetchedAt:-1}` · `{textHash:1}` · `{postId:1}` sparse · `{status:1, createdAt:-1}`.
  `draftingAt` is a short lock (5 min) so one import can never produce two drafts. A retry re-extracts in place until a draft exists; after that it creates a new record, so the draft's reference extraction never changes.
- Storage (`storage()` adapter): `importer/<recordId>/raw.html.gz` (the fetched page, ≤ 5 MB before compression) and `importer/<recordId>/extracted.json` (`{doc, text}`, the unedited extraction used for comparison). Kept with the record; there is no automatic expiry.
