# Database Schema — MongoDB / Mongoose

> Status: **Proposal, awaiting approval.** Updated as each phase implements its collections.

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

**authors** (1:1 public profile of a user; public pages never read `users`)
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

**follows** — `{ userId, authorId, createdAt }` · unique `{userId:1, authorId:1}` · `{authorId:1, createdAt:-1}`

### 1.3 Content

**posts**
| Field | Type | Notes |
|---|---|---|
| title, subtitle, excerpt | string | working copy |
| slug | string | unique (case-insensitive collation) |
| content | { doc: ProseMirrorJSON, contentSchemaVersion } | working copy |
| derived | { text?, wordCount, charCount, readingTimeMin, toc[{id,level,text}], linkCount, externalLinkCount, imageCount, missingAltCount, mediaIds[], internalPostIds[] } | computed on save; `text` excluded from default projections |
| featuredMediaId | → media? | |
| galleryMediaIds | → media [] (≤ 50) | |
| authorId | → authors | |
| coAuthorIds | → authors [] (≤ 5) | optional |
| authorSnapshot | { name, slug, avatarUrl } | display denormalization |
| categoryId | → categories | primary (any depth) |
| categoryPathIds | → categories [] | ancestors + self — filtering by parent includes children |
| categorySnapshot | { name, slug, path } | |
| tagIds | → tags [] (≤ 20) | |
| seo | { title, description, canonicalUrl, focusKeyword, secondaryKeywords[], og:{title,description,imageMediaId}, robots:{index,follow,noarchive,…}, schemaType, schemaExtra } | |
| status | `draft \| pending_review \| approved \| scheduled \| published \| rejected \| archived \| flagged` | |
| visibility | `public \| unlisted \| members` | |
| scheduledAt | Date? | |
| publishedAt, firstPublishedAt | Date? | |
| live | { revisionId, title, subtitle, excerpt, content, derived(subset), seo, featuredMediaId, categoryId, tagIds, publishedAt, updatedAt }? | **what the public site renders**; set on publish |
| headRevisionId | → postRevisions | latest saved revision |
| version | number | optimistic concurrency |
| editorialNotes | [{ by, text, at, blockId? }] (≤ 200, older moved to moderationActions) | |
| source | { type: `original\|syndicated\|guest\|imported`, url?, attribution? } | content source info |
| moderation | { riskScore?, band?, lastAnalysisId?, flaggedReason? } | |
| stats | { views, uniqueViews, likes, bookmarks, comments, shares, avgEngagedMs, completionRate, statsUpdatedAt } | job-maintained |
| deletedAt | Date? | |
Indexes:
- `{slug:1}` unique (collation strength 2)
- `{status:1, 'live.publishedAt':-1}` — public latest
- `{categoryPathIds:1, status:1, 'live.publishedAt':-1}`
- `{tagIds:1, status:1, 'live.publishedAt':-1}`
- `{authorId:1, status:1, updatedAt:-1}` — author dashboards, public author page
- `{status:1, scheduledAt:1}` partial `{status:'scheduled'}` — scheduler
- `{status:1, 'stats.views':-1}` — popular
- `{'derived.mediaIds':1}` — media usage tracking
- `{'derived.internalPostIds':1}` — backlinks / broken internal links
- `{'seo.title':1}`, `{'seo.description':1}` (hashed variants) — duplicate-meta reports
- text index (fallback search): `live.title`(10), `live.excerpt`(4), `derived.text`(1) — Atlas Search index instead when available

**postRevisions**
`{ postId, kind: 'snapshot'|'autosave', number (per post, snapshot only), authorUserId, reason: 'save'|'submit'|'approve'|'publish'|'restore'|'interval'|'import', title, subtitle, excerpt, content, seo, meta{categoryId, tagIds, featuredMediaId}, wordCount, contentHash, restoredFrom? }`
Indexes: `{postId:1, number:-1}` unique partial(kind:'snapshot') · `{postId:1, authorUserId:1}` unique partial(kind:'autosave') · `{postId:1, createdAt:-1}`
Growth: full snapshots (simple, robust restore). Optional retention policy (e.g. keep all publish/approve revisions + last 100 others) — never silent: pruning writes an audit entry and is off by default.

**categories**
`{ name, slug, description, imageMediaId?, parentId?, ancestors: [{_id, slug, name}] (≤ depth limit, default 4), path (e.g. "technology/ai"), depth, order, visibility: 'public'|'hidden', seo{title, description, ogImageMediaId}, layoutOverrides?, postCount }`
Indexes: `{path:1}` unique · `{parentId:1, order:1}` · `{'ancestors._id':1}` · `{slug:1, parentId:1}` unique
Invariants (service + transaction): parent ≠ self; new parent not in own subtree; depth ≤ limit; moving re-writes descendants' `ancestors/path` and enqueues post `categoryPathIds/categorySnapshot` refresh; delete requires empty or reassign target.

**tags** — `{ name, slug (unique), description?, seo?, postCount }` · `{postCount:-1}`

### 1.4 Media

**media**
`{ ownerUserId, kind: 'image'|'document'|'video'|'other', storage: { provider, bucket, key }, originalName, mime, size, checksum (sha256), width?, height?, variants: [{ width, format, key, size }] (≤ 12), alt, caption, title, credit, folderId?, tags[] (≤ 20), status: 'processing'|'ready'|'failed', usageCount, lastUsedAt?, deletedAt? }`
Indexes: `{folderId:1, createdAt:-1}` · `{ownerUserId:1, createdAt:-1}` · `{checksum:1}` (dedupe) · `{kind:1, createdAt:-1}` · text `{originalName, alt, caption, title}` · `{usageCount:1, createdAt:1}` (unused detection)
Usage is derived from `posts.derived.mediaIds` (+ authors, categories, theme) by a job → `usageCount`. No unbounded "usedBy" array.

**mediaFolders** — `{ name, parentId?, path }` · `{path:1}` unique

### 1.5 Engagement

**comments**
`{ postId, authorUserId?, guest?{name, emailHash}, parentId?, rootId?, depth (≤ 3), body (plain text / limited markdown, sanitized), status: 'pending'|'published'|'rejected'|'spam'|'flagged', spamScore?, ipPrefix?, likeCount, replyCount, editedAt?, deletedAt? }`
Indexes: `{postId:1, status:1, rootId:1, createdAt:1}` · `{rootId:1, createdAt:1}` · `{authorUserId:1, createdAt:-1}` · `{status:1, createdAt:-1}` (moderation queue)

**reactions** (likes & bookmarks)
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

### 1.7 Analytics 🅰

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

**redirects** — `{ from (normalized path, unique), to, type: 301|302, source: 'manual'|'slug_change'|'import', hits, lastHitAt?, enabled }` · `{from:1}` unique. Service rejects chains > 1 hop and loops (rewrites old redirects to the new target).

**linkChecks** — `{ url, urlHash (unique), lastStatus, lastCheckedAt, error?, foundInPostIds[] (≤ 500) }` · `{lastStatus:1}` — broken-link report.

**themes** — `{ key (unique, 'site'), draft: ThemeConfig, published: ThemeConfig, publishedVersion, history: [{version, config, publishedBy, at}] → moved to themeVersions when > 20 }` and **themeVersions** `{ version, config, publishedBy, at }` · `{version:-1}`

**websiteSettings** — keyed singleton documents, each Zod-typed:
`{ key: 'general'|'workflow'|'seo'|'analytics'|'moderation'|'comments'|'email'|'media'|'modules'|'system', value: {...}, version, updatedBy }` · unique `{key:1}`. `system` editable only with `settings.system`.

### 1.9 Notifications, audit, jobs, optional

**notifications** ✅ *implemented (Phase 3, in-app only; email delivery in Phase 8)*
`{ userId, type, title (≤140), body? (≤1000), link? (same-site path only), data?, readAt?, emailStatus?: 'pending'|'sent'|'skipped'|'failed' (reserved), createdAt }`
Indexes: `{userId:1, readAt:1, createdAt:-1}` (unread badge) · `{userId:1, createdAt:-1}` (history, keyset pagination) · TTL 180 d on `createdAt`
Current producers: `account.role_changed`, `account.unsuspended`.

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
