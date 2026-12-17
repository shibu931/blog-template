# Architecture — Customizable Blog CMS & Publishing Platform

> Status: **Approved with decisions D1–D7 (2026-12-16)** — see §16 for the confirmed decisions and their impact. Where §16 conflicts with an earlier section, §16 wins.
> Companion docs: [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md), [DEVELOPMENT_PROGRESS.md](DEVELOPMENT_PROGRESS.md).
> `SECURITY.md`, `API_DOCUMENTATION.md` and `SETUP.md` are created in Phase 1 and grown per phase.

## 0. Repository inspection

| Item | Finding |
|---|---|
| Working directory | `d:\blog` — **empty**: no source, no `package.json`, no lockfile |
| Version control | **Not a git repository** → `git init` is the first step of Phase 1 |
| Runtime | Node.js 24.14, npm 11.12 (no pnpm installed) |
| OS | Windows 11 (dev). Production target: Linux containers or Vercel (decision D1) |
| Existing code to preserve | None. No conflicting conventions. |

Consequence: greenfield. Every convention below is set by this document.

---

## 1. System architecture

### 1.1 Shape: a modular monolith with two processes

```
                ┌───────────────────────────────────────────────────────────┐
 Browser ──────►│  Next.js app (App Router, Node runtime)                    │
 (reader,       │                                                           │
  author,       │  app/(site)      public website — RSC, cached, tagged     │
  admin)        │  app/(auth)      sign-in / sign-up / verify / reset       │
                │  app/admin       dashboard — RSC + client islands         │
                │  app/api         route handlers (collect, upload, cron,   │
                │                  oauth, export, v1 read API, webhooks)    │
                │        │ Server Actions / RSC reads                       │
                │        ▼                                                  │
                │  src/modules/*   services · policies · queries · models   │
                │  src/server/*    db · auth · rbac · cache · jobs · log    │
                └───────┬───────────────────────┬───────────────────────────┘
                        │                       │ enqueue
                        ▼                       ▼
              ┌──────────────────┐     ┌────────────────────────────┐
              │ MongoDB (content)│     │ Worker process (same code)  │
              │ users, posts, …  │◄────┤ scheduled publish, rollups, │
              └──────────────────┘     │ moderation analysis, email, │
              ┌──────────────────┐     │ image variants, link checks │
              │ MongoDB          │◄────┤ sitemap, counters           │
              │ (analytics; may  │     └────────────────────────────┘
              │  be same cluster)│
              └──────────────────┘
   Object storage (S3/R2/MinIO) for media · SMTP/Resend for email · optional Redis
```

**Why a modular monolith, not microservices:** one deployable, one type system, one transaction boundary for editorial work. Module boundaries are enforced by folder structure and lint rules, so a module (analytics is the likely candidate) can be extracted later without rewriting callers.

**Two processes from the same codebase:**
1. **Web** — Next.js server. Handles requests only; never runs long work inline.
2. **Worker** — *superseded by §16.1 (Vercel Hobby): no separate process; jobs are drained by `/api/cron/tick` and `after()`.*

**Two logical databases:** content and analytics use separate Mongoose connections (`MONGODB_URI`, `ANALYTICS_MONGODB_URI`, defaulting to the same cluster/different DB). Analytics write volume can then be moved to its own cluster without code changes. This is the main "scale independently" lever.

### 1.2 Request-path rules

- **Public reads** are React Server Components reading through module query functions, wrapped in the Next cache with tags (`post:<id>`, `posts`, `category:<id>`, `author:<id>`, `theme`, `settings`). Mutations call `revalidateTag`. Per-user bits (liked? bookmarked? live view count) are small client islands that fetch after load, so article pages stay static/ISR.
- **Dashboard reads** are RSC with `requirePermission()` at the top of each page/query; no caching across users.
- **Mutations** go through one `defineAction()` wrapper (§10). There is no other path to the database from the UI.
- **Business logic lives only in `services`.** Server Actions, route handlers and worker jobs are thin adapters over the same service functions.

### 1.3 Cross-cutting layers (`src/server/`)

| Layer | Responsibility |
|---|---|
| `db/` | Connection caching on `globalThis` (HMR/serverless safe), `withTransaction()`, model registration guard, `strictQuery` on, lazy model accessors (`defineModel`) so imports never open connections. |
| `auth/` | Sessions, password hashing, OAuth, `getSession()` (React `cache()` per request). |
| `rbac/` | Permission catalog, role resolution, `can()` / `authorize()` + per-resource policies. |
| `actions/` | `defineAction()` — validate → authenticate → authorize → rate-limit → service → audit → revalidate → typed `Result`. |
| `jobs/` | Mongo-backed queue (`jobs` collection, lease + retry + backoff), cron registry. |
| `cache/` | Tag helpers, in-process LRU for hot config (roles, settings, theme) with tag-based busting. |
| `rate-limit/` | Adapter: Mongo (default, TTL docs + atomic `$inc`) or Redis. |
| `storage/` | Adapter: local FS (dev) / S3-compatible (prod). |
| `email/` | Adapter: SMTP (dev via Mailpit) / Resend; templates via React Email. |
| `log/` | pino structured logs with request id; optional Sentry. |
| `errors/` | `AppError` hierarchy (`NotFound`, `Forbidden`, `Validation`, `Conflict`, `RateLimited`) → mapped to HTTP / action results. Never leak internals. |
| `env.ts` | Zod-validated environment; app refuses to boot on missing/invalid secrets. |

---

## 2. Folder structure

```
d:\blog
├─ src/
│  ├─ app/
│  │  ├─ (site)/                      # public website (theme-rendered)
│  │  │  ├─ page.tsx                  # homepage → section renderer
│  │  │  ├─ content/page.tsx · content/[slug]/page.tsx   # D7
│  │  │  ├─ category/[...path]/page.tsx
│  │  │  ├─ tag/[slug]/page.tsx
│  │  │  ├─ author/[slug]/page.tsx
│  │  │  ├─ search/page.tsx
│  │  │  ├─ (lists)/latest|trending|popular/page.tsx
│  │  │  └─ account/…                 # registered-user profile, bookmarks, prefs
│  │  ├─ (auth)/sign-in|sign-up|verify-email|reset-password|…
│  │  ├─ admin/
│  │  │  ├─ layout.tsx                # shell: sidebar, topbar, command search
│  │  │  ├─ page.tsx                  # overview
│  │  │  ├─ posts/ · posts/[id]/edit · posts/[id]/analytics · posts/[id]/revisions
│  │  │  ├─ categories/ tags/ media/ comments/ authors/ users/ roles/
│  │  │  ├─ moderation/ analytics/ seo/ redirects/ appearance/ notifications/
│  │  │  ├─ audit-log/ settings/ (system settings: super admin only)
│  │  ├─ api/
│  │  │  ├─ collect/route.ts          # analytics ingestion (beacon)
│  │  │  ├─ upload/route.ts           # streamed, validated media upload
│  │  │  ├─ auth/oauth/[provider]/…   # OAuth start + callback
│  │  │  ├─ cron/[job]/route.ts       # secret-authenticated job trigger
│  │  │  ├─ export/[report]/route.ts  # streamed CSV
│  │  │  └─ v1/…                      # optional read-only public JSON API
│  │  ├─ sitemap.ts · robots.ts · feed.xml/route.ts · opengraph-image.tsx
│  │  └─ layout.tsx · not-found.tsx · error.tsx · global-error.tsx
│  ├─ modules/
│  │  └─ <module>/                    # one folder per module (list below)
│  │     ├─ model.ts                  # Mongoose schema + indexes
│  │     ├─ schemas.ts                # Zod input/output schemas (shared client+server)
│  │     ├─ types.ts
│  │     ├─ queries.ts                # read functions (DAL), server-only
│  │     ├─ service.ts                # business logic, server-only
│  │     ├─ policies.ts               # resource-level authorization
│  │     ├─ actions.ts                # 'use server' — thin, via defineAction
│  │     ├─ jobs.ts                   # job handlers registered with the queue
│  │     ├─ components/               # module UI (server + client)
│  │     ├─ utils.ts
│  │     └─ index.ts                  # the module's public API (only import path for others)
│  ├─ server/                         # cross-cutting (see §1.3)
│  ├─ components/
│  │  ├─ ui/                          # shadcn primitives (owned, customized)
│  │  └─ shared/                      # DataTable, DateRangePicker, EmptyState, StatCard, Chart…
│  ├─ themes/                         # theme engine: registry, presets, section + variant components
│  ├─ editor/                         # TipTap: extensions, toolbars, renderer, schema
│  ├─ lib/                            # pure, isomorphic helpers (no I/O)
│  ├─ (no worker folder — see §16.1)
│  ├─ tracker/                        # tiny analytics client script (built separately, <3 KB gz)
│  └─ env.ts
├─ scripts/                           # seed, migrate, create-super-admin, reindex
├─ migrations/                        # versioned data migrations (migrate-mongo style)
├─ tests/  unit/ integration/ e2e/ fixtures/
├─ docker/ docker-compose.yml         # mongo replica set, mailpit, minio (dev)
└─ *.md                               # living documentation
```

**Modules (`src/modules/`):** `auth`, `users`, `rbac`, `authors`, `posts` (incl. workflow + revisions), `categories`, `tags`, `media`, `comments`, `engagement` (likes, bookmarks, follows, shares), `moderation` (reports, actions, cases), `content-quality` (spam, duplicate, quality detectors), `analytics` (ingest, sessions, rollups, queries — website/post/author views), `seo` (metadata, schema.org, redirects, health, links), `themes`, `search`, `notifications`, `newsletter`, `audit`, `settings`, `transactions` (optional UTR module, feature-flagged).

**Boundary rules (lint-enforced with `eslint-plugin-boundaries` or `import/no-restricted-paths`):**
- Modules import other modules only via `@/modules/<name>` (their `index.ts`), never deep paths.
- `service.ts`/`queries.ts`/`model.ts` import `server-only`; client components cannot pull them in.
- `components/` never import `model.ts`.
- `src/lib` has no I/O and is safe on both sides.

---

## 3. Database design (summary)

Full design, field lists, indexes and ER diagram: **[DATABASE_SCHEMA.md](DATABASE_SCHEMA.md)**.

Principles:
1. **Reference, don't embed, anything unbounded** — revisions, comments, reactions, media usage, fingerprints and analytics live in their own collections. Embedded arrays are bounded (tags ≤ 20, category ancestors ≤ depth limit).
2. **Denormalize only display data with a sync path** — post cards carry `authorSnapshot` / `categorySnapshot` (name, slug, avatar), refreshed by a job when the source changes. Counters (`stats.views`, `likes`, `comments`) are denormalized and written by jobs or atomic `$inc`.
3. **Working copy vs live copy** — a post has its editable working fields and a `live` subdocument (the last approved/published content). Editing a published article never changes what readers see until the change passes the workflow again.
4. **Transactions for multi-document invariants** (status change + revision + audit log; category move + descendant updates). **Requires a replica set** even in dev — docker-compose runs a single-node replica set.
5. **Schema versioning** — every document carries `schemaVersion`; editor content carries `contentSchemaVersion`. Migrations in `migrations/` are idempotent and run by `npm run migrate`.

---

## 4. Entity relationship diagram

See the Mermaid ER diagram in [DATABASE_SCHEMA.md §2](DATABASE_SCHEMA.md#2-entity-relationship-diagram).

---

## 5. Authentication & permission architecture

### 5.1 Authentication

**Recommendation: own session implementation on well-known primitives** (decision D2; alternative: Better Auth).

| Concern | Design |
|---|---|
| Passwords | Argon2id via `@node-rs/argon2` (native, no node-gyp). Params from OWASP (m=19 MiB, t=2, p=1). Breached-password check optional (HIBP k-anonymity). |
| Session token | 32 random bytes, base32. **Only `SHA-256(token)` is stored** in `sessions`; DB leak ≠ session hijack. |
| Cookie | `__Host-session`, `HttpOnly; Secure; SameSite=Lax; Path=/`. 30-day sliding expiry, refreshed when < 15 days remain. |
| Session record | `userId, tokenHash, createdAt, lastUsedAt, expiresAt (TTL index), ip (truncated /24 or /48), userAgent summary, revokedAt`. |
| Revocation | Delete doc; "sign out everywhere"; automatic revocation on password change, suspension, role downgrade. |
| Email verification / reset | Single-use tokens, hashed, 15–60 min TTL in `verificationTokens`; constant-time compare; reset invalidates all sessions. |
| Login monitoring | `loginAttempts` (TTL 30 d): per-account + per-IP counters → progressive delay, temporary lock, audit + admin alert on spikes. Uniform error message (no user enumeration). |
| OAuth (optional) | `arctic` (provider clients, PKCE, state) → `accounts` collection linking provider identities to users. Linking to an existing email requires that email to be verified on both sides. |
| 2FA (stretch) | TOTP via `@oslojs/otp`; required for Super Admin when enabled. |
| CSRF | Server Actions: Next's built-in Origin/Host check + `SameSite=Lax`. Mutating route handlers: explicit Origin check helper. |

`proxy.ts`/`middleware.ts` (name depends on the installed Next major) only does an **optimistic** redirect when the cookie is absent. It is never trusted for authorization. Real checks happen in the data access layer on every page, action and route.

*Why not Auth.js:* its credentials provider deliberately discourages DB sessions with passwords; email verification and reset flows are DIY anyway. *Why not Better Auth by default:* solid option, but it owns the user/session schema and its MongoDB adapter bypasses Mongoose. We need tight coupling between sessions, suspension, RBAC versioning and audit. The owned implementation is ~600 lines of well-trodden code following the Lucia/Copenhagen Book guidance, and it is fully tested in Phase 2.

### 5.2 Authorization: permissions + roles + policies

Three layers, all server-side:

1. **Permission catalog (code)** — a typed constant, the single source of truth:
   ```ts
   export const PERMISSIONS = {
     'post.create': …, 'post.read.own': …, 'post.read.any': …,
     'post.update.own': …, 'post.update.any': …, 'post.submit': …,
     'post.review': …, 'post.publish.own': …, 'post.publish.any': …,
     'post.schedule': …, 'post.delete.own': …, 'post.delete.any': …,
     'post.revision.restore': …, 'category.manage': …, 'tag.manage': …,
     'media.upload': …, 'media.manage.own': …, 'media.manage.any': …,
     'comment.create': …, 'comment.reply.ownPosts': …, 'comment.moderate': …,
     'moderation.queue': …, 'moderation.decide': …, 'moderation.rules.manage': …,
     'analytics.site': …, 'analytics.author.own': …, 'analytics.author.any': …,
     'analytics.post.own': …, 'analytics.post.any': …,
     'user.read': …, 'user.manage': …, 'user.suspend': …, 'admin.manage': …, 'role.manage': …,
     'author.manage': …, 'author.verify': …,
     'seo.manage': …, 'redirect.manage': …, 'theme.edit': …, 'theme.publish': …,
     'settings.site': …, 'settings.system': …, 'audit.read': …, 'transaction.manage': …,
     'reaction.create': …, 'report.create': …,
   } as const;
   export type Permission = keyof typeof PERMISSIONS;
   ```
   `npm run seed` syncs it into the `permissions` collection (for display/role editing). The DB never invents permissions.

2. **Roles (DB)** — `roles` documents `{ key, name, rank, permissions[], isSystem }`. Six system roles seeded (super_admin 100, admin 80, moderator 60, author 40, user 10; guest is the implicit no-session role). Admins may create custom roles from the catalog. Rules:
   - You cannot grant a permission you do not hold.
   - You cannot modify a user whose role rank ≥ yours (only Super Admin manages Admins).
   - `settings.system`, `role.manage`, `admin.manage` are only grantable by Super Admin.
   - The last Super Admin cannot be demoted, suspended or deleted.
   Roles are cached in-process (LRU, invalidated by `role:<key>` tag and a `rolesVersion` counter in settings).

3. **Policies (code, per resource)** — ownership and state rules that permissions alone can't express:
   ```ts
   postPolicy.canUpdate(actor, post) =
        can(actor,'post.update.any')
     || (can(actor,'post.update.own') && post.authorId.equals(actor.authorId)
         && ['draft','rejected','pending_review'].includes(post.status));
   ```
   Queries are also **scoped**: `postQueries.listForActor(actor, filters)` adds `{ authorId: actor.authorId }` unless the actor holds `post.read.any`. A forgotten check then fails closed and returns nothing, rather than leaking data.

API: `requireSession()`, `requirePermission(p)`, `authorize(policy, action, resource)` throw `Forbidden`/`Unauthorized` (pages map them to `notFound()` for private resources so their existence isn't revealed).

**Role → permission matrix (default):**

| Capability | Super Admin | Admin | Moderator | Author | User |
|---|:-:|:-:|:-:|:-:|:-:|
| System settings, roles, admins | ✔ | – | – | – | – |
| Site settings, theme, SEO, redirects | ✔ | ✔ | – | – | – |
| Users / authors management | ✔ | ✔ (rank < 80) | – | – | – |
| Any post: read/update/publish/delete | ✔ | ✔ | read pending/flagged | – | – |
| Own post: create/update/submit | ✔ | ✔ | – | ✔ | – |
| Publish/schedule own directly | ✔ | ✔ | – | setting-gated | – |
| Review queue, approve/reject, flag, suspend | ✔ | ✔ | ✔ | – | – |
| Moderation rules config | ✔ | ✔ | – | – | – |
| Site analytics | ✔ | ✔ | – | – | – |
| Own author/post analytics | ✔ | ✔ | – | ✔ | – |
| Audit log | ✔ | read (non-system) | – | – | – |
| Comment, like, bookmark, report, follow | ✔ | ✔ | ✔ | ✔ | ✔ |

---

## 6. Rich text editor architecture

**Engine: TipTap (v3, ProseMirror).** Before Phase 5, verify which extensions are open-source in the installed version; drag handle, unique IDs and table-of-contents moved to MIT in 2025. Anything still paid gets an in-house replacement.

### 6.1 One schema, two interfaces

```
src/editor/
├─ schema/           # the canonical node + mark list (shared by editor, server validator, renderer)
├─ extensions/       # custom nodes: callout, accordion, gallery, figure(image+caption),
│                    # embed (youtube|x|instagram|… allowlist), button, footnote, htmlBlock,
│                    # internalLink, …
├─ ui/
│  ├─ simple/        # toolbar: heading select, B/I/U/S, align, lists, quote, link, image, basic table, undo/redo, preview
│  └─ advanced/      # + slash menu, drag handle, bubble menus, table ops, colors, sizes, blocks…
├─ panels/           # SEO panel, document outline/TOC, checks, revisions, AI assist
├─ render/           # JSON → React (server) renderer
└─ analysis/         # derive(): text, words, reading time, headings, links, images, hashes
```

- **Simple and Advanced modes share one document schema.** Modes differ only in which *commands/UI* are exposed. A document created in Advanced mode opens in Simple mode with all nodes rendered and editable as blocks, but Simple mode cannot insert advanced nodes. Mode is a per-user preference; admins can force Simple for a role.
- **Bundle:** the editor is `dynamic(() => import(...), { ssr: false })` and loaded only in `/admin/posts/[id]/edit`. Advanced-only extensions (tables, code highlighting via lowlight, embeds) are lazy chunks.

### 6.2 Storage format

- Content is stored as **ProseMirror JSON** (`content.doc`) with `contentSchemaVersion`. It is structured, diffable and versionable, and HTML is never the source of truth.
- On every save the server:
  1. Parses with Zod (shape) and **validates against the ProseMirror schema** (`Node.fromJSON(schema, doc).check()`) in Node, so unknown nodes or marks are rejected.
  2. Validates attrs: link `href` protocol allowlist (`http`, `https`, `mailto`, relative); embed URLs matched against provider allowlist and **normalized to a provider + id** (no raw iframe src stored); image `src` must reference our media library or an allowlisted host; colors/font sizes from allowlisted token values.
  3. **Sanitizes `htmlBlock` nodes with `sanitize-html`** using a strict allowlist (no `script`, `style`, `on*`, `javascript:`; iframes only via embed node). Only roles with `post.htmlBlock` may insert them.
  4. Computes **derived fields**: plain text, word count, character count, reading time, heading outline (TOC with stable ids), outbound/internal links, media ids, image alt coverage, content hashes. These feed search, SEO health, media usage, moderation and duplicate detection.

### 6.3 Public rendering

`src/editor/render` maps node types to **React Server Components**. There is no `dangerouslySetInnerHTML` except the already-sanitized `htmlBlock`, re-sanitized at render as defense in depth. Code blocks are highlighted **server-side with Shiki** (zero client JS). Embeds render as click-to-load facades (privacy and performance). Images go through `next/image` with our media variants.

### 6.4 Editing lifecycle

| Feature | Design |
|---|---|
| Autosave | Debounced (2 s idle / 30 s max) Server Action writing a single **autosave slot** per (post, user) in `postRevisions` (`kind:'autosave'`, upserted). It does not create a revision per keystroke. |
| Draft recovery | Also mirrored to IndexedDB locally; on open, if local or autosave content is newer than the saved head, offer restore/diff. |
| Concurrency | Optimistic locking: every save sends `baseVersion`; mismatch → `Conflict` with a choice (overwrite / reload / open diff). Soft edit-lock indicator ("Alice is editing"). Real-time co-editing (Yjs) is out of scope and can be added later via TipTap Collaboration. |
| Version history | Immutable `postRevisions` snapshot on: manual save, submit, approve, publish, restore, and every N minutes of active editing. Compare = word-level diff of derived text + structural block diff; Restore creates a *new* revision. History is never overwritten. |
| Checks panel | Word/char count, reading time, TOC, link validation (internal links resolved by id; external checked by background job), alt-text coverage, structure rules (single H1, no skipped heading levels, min length, featured image present). |
| SEO panel | SEO title, meta description (with length meters and SERP preview), slug (uniqueness check; changing a published slug auto-creates a 301), canonical, focus + secondary keywords (density/placement hints), OG title/description/image, robots (index/follow/noarchive…), schema type (Article / NewsArticle / BlogPosting / HowTo / FAQ from accordion blocks). |
| Internal linking | `@`-style link picker searching published posts; stored as `internalLink` node with `postId` so links survive slug changes. |
| AI assistance | `WritingAssistant` interface (`grammar`, `readability`, `summarize`, `headlines`, `keywords`) with a **no-op/local default** (readability via Flesch-Kincaid, keywords via TF-IDF, duplicates via our own detector). An LLM provider adapter is optional and enabled by env + setting. Publishing never depends on it. |

---

## 7. Analytics collection & aggregation architecture

This is the module most likely to cause scaling pain, so it is designed as a pipeline from day one.

### 7.1 Collection

```
tracker.js (≤3 KB, first-party, served from /t.js)
  ├─ queues events in memory, flushes via navigator.sendBeacon / fetch keepalive
  ├─ batch: up to 20 events or 10 s or pagehide
  └─ POST /api/collect  { v, sid, vid?, events:[{ id(uuid), type, ts, path, props }] }

/api/collect (route handler, Node runtime)
  1. size limit (16 KB), Zod parse, event-type allowlist, props schema per type
  2. drop bots (isbot UA list + headless heuristics), drop DNT/GPC if configured
  3. rate-limit per IP+sid
  4. enrich: UA → device/browser/os (bowser); country/region from CDN header
     (cf-ipcountry / x-vercel-ip-country) or optional local MaxMind GeoLite2 — IP is then discarded
  5. classify source: utm_* > known referrer lists (search, social, email) > direct
  6. insertMany(ordered:false) into analyticsEvents — unique index on eventId makes retries idempotent
  7. upsert analyticsSessions (landing, exit, pageviews, engagedMs, source, utm, device …)
  8. respond 204 immediately
```

**Events:** `page_view, session_start, article_view, article_engagement (activeMs heartbeat), scroll_depth (25/50/75/100), reading_progress, article_complete, internal_link_click, external_link_click, search, comment_submit, like, bookmark, share, newsletter_signup`. Server-originated events (comment_submit, like, newsletter_signup) are emitted by services, not trusted from the client.

**Privacy & consent (configurable in settings):**
- **Consent given** → first-party `vid` cookie (random UUID, 13 months, no cross-site use). Enables returning-visitor and new/returning metrics.
- **No consent / cookieless mode** → visitor id = `HMAC(dailySalt, ip + UA + siteId)`, salt rotated and deleted daily (Plausible-style). Unique-per-day counts still work; returning-visitor metrics show "not available" instead of being guessed.
- **Never stored:** raw IP, full UA string, user id on events (logged-in status is a boolean), query strings beyond `utm_*` and an allowlist, search terms beyond normalized query text.
- No fingerprinting (canvas, fonts, etc.).

**"Not double-counted" guarantees:** client event UUIDs plus a unique index (retries/beacon duplicates), one `article_view` per (session, post) per 30 min via a session-scoped key, a bot filter, and idempotent rollups (§7.2).

### 7.2 Aggregation

```
analyticsEvents (raw, TTL 90–400 d configurable)
        │  rollup job every 5 min for the current hour,
        │  hourly job finalizes hour H-1, re-runs H-2..H-6 for late events
        ▼
analyticsAggregates { grain: 'hour'|'day', bucketStart, dim, key, metrics{…}, uniques: HLL }
        │  daily job builds day buckets from hour buckets; month buckets from day buckets
        ▼
Dashboards query ≤ ~400 aggregate docs per chart, never raw events
```

- Rollups **recompute a window and replace** it (`$group` → `$merge` on `{grain,bucketStart,dim,key}` `whenMatched:'replace'`). Re-running is safe, and a watermark in `jobs` state tracks progress.
- **Dimensions:** `site`, `page`, `post`, `author`, `category`, `source`, `referrer`, `utm_campaign` (+ source/medium/term/content), `device`, `browser`, `os`, `country`, `landing`, `exit`, `search_query`.
- **Metrics:** pageviews, sessions, new/returning sessions, bounces, engagedSessions, totalEngagedMs, scroll depth buckets, completions, internal/external clicks, shares, likes, bookmarks, comments, signups.
- **Unique visitors are not additive across days.** Each bucket stores a **HyperLogLog sketch** (precision 11, ~1.5 KB, ±2.3%), merged for arbitrary ranges. The UI labels these as estimates. Sketches are kept only for `site`, `post`, `author`, `category` and `campaign` dimensions to bound storage.
- **Real-time** (last 30 min) reads raw events directly with a `{ts:-1}` index (small window) and polls every 15 s.
- **Post counters:** `posts.stats.views` is updated from rollups every 5 min (batched `bulkWrite`), never per request. This avoids hot-document write contention.
- **Comparisons** (post vs category avg, vs author avg, vs site avg, vs previous period) are computed from the same daily aggregates.
- **Exports:** streamed CSV from aggregates via `app/api/export/[report]` (permission-checked, rate-limited).

**Metric definitions** (documented in the UI tooltips; configurable thresholds):
bounce = session with 1 pageview and < 10 s engaged; engaged session = ≥ 10 s engaged or ≥ 2 pageviews or a conversion event; completion = `article_complete` (≥ 90% scroll + min active time proportional to reading time).

### 7.3 Author performance score

Transparent and configurable: a weighted sum of **percentile ranks** within the selected period over: engaged views, average engaged time per view, completion rate, returning-reader share, engagement actions per 1k views, publishing consistency, minus moderation penalties (rejections, confirmed spam). Weights live in settings. The UI shows the breakdown, never just the final number. A minimum sample size (e.g. ≥ 300 views) is required, otherwise "insufficient data". Raw page views are deliberately a minority input.

### 7.4 UTM vs UTR (kept separate)

- **UTM** = campaign attribution. Parsed on landing, stored on the session. Attribution persists via the consented `vid` cookie, with first-touch and last-touch both stored and a 30-day attribution window. Conversions (signup, comment, like) are attributed to session and visitor campaigns. `campaigns` collection = optional registry to label and group raw `utm_campaign` values; analytics works without it.
- **UTR** = transaction reference, in an **optional `transactions` module** behind `modules.transactions.enabled` (default off). It is a ledger only: `utr` (unique), status, userId, authorId, amount/currency, timestamps, status history. There is no payment processing and nothing in the core publishing path references it.

---

## 8. Moderation & duplicate detection architecture

### 8.1 Pipeline

```
post submitted / updated-after-submit / comment created / account event
        │ enqueue  content.analyze  (comments: fast sync pre-check + async deep check)
        ▼
ContentAnalyzer
  ├─ normalize(text)     NFKC, lowercase, strip markup/punctuation, collapse whitespace
  ├─ detectors[]         each: { id, version, run(ctx) → Signal[] }
  │    spam.links · spam.phrases · spam.urls(blocklist, shorteners, punycode) ·
  │    spam.frequency · spam.repeatSubmission · spam.accountBehavior ·
  │    quality.thin · quality.repetition · quality.gibberish · quality.stuffing ·
  │    quality.metadataMismatch · dup.exact · dup.normalized · dup.nearMinHash ·
  │    dup.title · dup.paragraph · dup.embedding (optional adapter)
  ├─ score = clamp(Σ weight_i × severity_i)  →  band: low / medium / high
  └─ policy (settings): high → auto-flag + queue ; medium → queue with badge ; low → pass
        ▼
spamDetections (result: score, band, signals[{code, severity, explanation, evidence, matches}])
moderationReports (queue item, if not low)
notifications → moderators
```

**Signal design:** every signal carries a human-readable explanation and evidence ("14 external links in 600 words; threshold 8", "72% of 5-word shingles match *'How to…'* by @bob — view comparison"). Scores are **risk indicators, never verdicts**. Content is **never auto-rejected**. The most automation does is auto-flag and hold for review, and that is configurable. The UI never labels content "AI-generated". At most a "unnatural text patterns" signal appears, explicitly marked low confidence.

### 8.2 Duplicate detection levels

| Level | Technique | Storage / query |
|---|---|---|
| 1. Exact | SHA-256 of derived plain text | `contentFingerprints.exactHash` indexed |
| 2. Normalized | SHA-256 of normalized text | `normHash` indexed |
| 3–4. Similar / near-duplicate | 5-word shingles → **MinHash** (128 perms) → **LSH** 32 bands × 4 rows | `bands: [string]` multikey index → candidates → exact Jaccard on candidates' shingles → similarity % |
| 5. Title | normalized title hash (exact) + character-trigram Jaccard on LSH/text-search candidates | indexed |
| 6. Paragraph | hash of each normalized paragraph ≥ 25 words | `contentParagraphs { hash, postId, idx }` indexed |
| optional | embeddings (provider adapter) + Atlas Vector Search | off by default |

Scope: compared against published posts, drafts, pending submissions and rejected/archived posts. The visibility of matches respects permissions: an author sees "similar to an existing article", while moderators see links.
**Common topic ≠ duplicate:** shingle similarity on running text (not keywords), plus boilerplate suppression (paragraphs appearing in > N posts, e.g. disclaimers, are ignored).

Cost is O(candidates), not O(corpus): LSH turns "compare with every post" into an index lookup.

### 8.3 Moderation workflow & dashboard

- Queue views: pending submissions, flagged posts, spam candidates, duplicate candidates, reported comments, suspicious accounts. Sorted by risk and age, with SLA timers.
- Actions: approve, reject (reason required, template list), request edits (inline notes on blocks), flag, suspend (removes from public, status `flagged`), escalate (to admin), mark false positive (feeds rule tuning stats).
- Every action writes an immutable `moderationActions` entry plus an `auditLogs` entry, in the same transaction as the status change.
- **Comments:** synchronous cheap checks at submit (honeypot, min time-to-submit, link count, blocklist, per-user/IP rate, account age) → `pending | published | spam`. The deep async check can move comments later. An optional Akismet adapter is available.

---

## 9. Website template & customization architecture

### 9.1 Theme = validated JSON config, rendered by a component registry

```ts
ThemeConfig = {
  preset: 'minimal-editorial' | 'modern-magazine' | 'tech-blog' | 'personal' | 'news-portal' | 'docs',
  tokens: { colors: { light: {...}, dark: {...} }, radius, spacing scale, containerWidth,
            typography: { headingFont, bodyFont, monoFont, scale, lineHeight } },
  header:  { variant: 'centered'|'split'|'stacked'|'minimal', sticky, showSearch, cta? },
  navigation: { items: NavItem[] /* links to categories/pages/urls, max depth 2 */ },
  homepage: { sections: Section[] },
  listing:  { cardVariant: 'classic'|'horizontal'|'overlay'|'compact'|'text', columns, pagination: 'pages'|'infinite' },
  article:  { layout: 'centered'|'with-sidebar'|'wide-hero'|'docs', showToc, showProgress, showShare, … },
  sidebar:  { widgets: Widget[] },
  footer:   { variant, columns: FooterColumn[], social, copyright },
}
Section = { id, type: 'hero'|'featured'|'latest'|'trending'|'popular-categories'|'featured-authors'
           |'most-read'|'editors-picks'|'newsletter'|'promo'|'category-feed'|'custom-html',
           enabled, variant, heading?, description?, limit,
           source?: { mode:'auto'|'manual', postIds?, categoryId?, tagId?, window? } }
```

- **Rendering:** `src/themes/registry.ts` maps `(section.type, variant)` to a React Server Component. The homepage is `sections.filter(enabled).map(render)`. Adding a layout means adding a component plus an enum value. Ordinary design changes need no code changes.
- **Tokens → CSS variables** injected in the root layout. Tailwind v4 theme variables reference them (`--color-primary: var(--site-primary)`), so shadcn and site components restyle automatically, including dark mode. All values are Zod-validated (colors as hex/oklch regex, lengths from scales), so no arbitrary CSS strings are accepted.
- **Fonts:** `next/font` resolves fonts **at build time**, so runtime-chosen arbitrary Google fonts are not possible without hurting performance. Design: a **curated font set (~12 families)** self-hosted via `next/font` with `preload:false` except the active pair, exposed as CSS variables and selected by token. Adding a font is a code change (documented).
- **Draft / preview / publish:** `themes` has `draft` and `published` configs plus a version history. Admin edits the draft; **Preview** uses Next `draftMode()` to render the live site with the draft config in an iframe beside the form, with responsive viewport toggles. **Publish** copies draft → published, snapshots a version, and calls `revalidateTag('theme')`. Rollback to any version is available.
- **Presets:** six JSON presets seeded; "Apply preset" replaces the draft (with confirmation), and the user can then tweak.
- **Safety:** no user-supplied JavaScript, no template languages, no raw CSS. The `custom-html` section and `promo` blocks pass through the same `sanitize-html` policy as editor HTML blocks and are Super Admin/Admin only.
- **Category-specific layouts:** categories may override `listing` and `article` fields of the theme config (a partial, validated object).

---

## 10. API & Server Actions strategy

| Use | Mechanism | Why |
|---|---|---|
| Dashboard & account mutations (forms, editor saves, moderation decisions, settings) | **Server Actions** via `defineAction` | Type-safe end-to-end, progressive enhancement with React Hook Form, built-in Origin check. |
| Page data | **RSC calling module `queries`** directly | No internal HTTP hop, no N+1 over the network, streaming with Suspense. |
| Analytics ingestion | Route handler `POST /api/collect` | Called by `sendBeacon`, needs custom size limits, 204, no RSC payload. |
| Media upload | Route handler `POST /api/upload` (streamed, multipart) | Streaming + size limits; Server Actions have body limits and buffer. |
| OAuth callbacks, email links | Route handlers / pages | External redirects. |
| Cron / job triggers | `POST /api/cron/[job]` with `CRON_SECRET` bearer + constant-time compare | Serverless deployment path. |
| CSV/report export | Route handler, streamed | Large responses, download headers. |
| Sitemap, robots, RSS, OG images | Next metadata routes | Native caching. |
| Third-party / headless consumers | Optional **read-only** `GET /api/v1/*` (posts, categories, authors), versioned, cached, rate-limited | External integrations without exposing actions. |

**`defineAction` contract:**
```ts
export const submitPost = defineAction({
  input: submitPostSchema,               // Zod; same schema used by the client form
  permission: 'post.submit',             // coarse check
  rateLimit: { key: 'post.submit', limit: 20, window: '1h' },
  audit: 'post.submitted',
  handler: async ({ input, actor }) => postService.submit(actor, input.postId),  // policy inside service
});
// returns { ok: true, data } | { ok: false, error: { code, message, fieldErrors? } }
```
Every Server Action is a public POST endpoint, so the wrapper makes skipping auth impossible by construction: an action without `permission` must declare `public: true`, and a unit test asserts every exported action is wrapped.

---

## 11. Recommended third-party libraries

Versions are pinned at install time to the latest stable; majors are noted where APIs differ.

| Concern | Library | Why this one |
|---|---|---|
| Framework | **Next.js** (latest stable, App Router), **React 19**, **TypeScript** strict | Required by spec. |
| Styling / UI | **Tailwind CSS v4**, **shadcn/ui** (Radix primitives), **lucide-react** | Required. shadcn is copied-in source, so we own and customize it. |
| Forms / validation | **react-hook-form**, **zod**, `@hookform/resolvers` | Required. One schema shared by client and server. |
| DB | **mongoose** | Required. Schemas, middleware, transactions. |
| Passwords | **@node-rs/argon2** | Argon2id, prebuilt binaries (works on Windows dev), fast. |
| Auth primitives | **@oslojs/crypto**, **@oslojs/encoding**, **arctic** (OAuth), optional `@oslojs/otp` | Small, audited primitives from the Lucia author; no framework lock-in. |
| Editor | **@tiptap/react**, **@tiptap/pm**, starter-kit + official extensions, **lowlight** (editor-side highlighting) | Required; modular extension architecture. |
| Server code highlighting | **shiki** | Zero client JS, accurate grammars. |
| HTML sanitization | **sanitize-html** | Pure Node, no jsdom; strict allowlists. |
| Charts | **recharts** (via shadcn chart wrappers) | shadcn-native styling, enough for line/area/bar/pie/funnel. |
| Tables | **@tanstack/react-table** | Headless; server-side pagination/sort/filter; used by shadcn data table. |
| Dates | **date-fns** + **@date-fns/tz** | Tree-shakeable, timezone-correct ranges for analytics buckets. |
| Image processing | **sharp** | Variants (AVIF/WebP), EXIF strip, dimension checks. Also used by `next/image`. |
| File type sniffing | **file-type** | Magic-byte validation, not trusting extensions/MIME. |
| Object storage | **@aws-sdk/client-s3** | Works with S3, Cloudflare R2, MinIO (dev). |
| Jobs | **Own Mongo-backed queue** (~300 lines) + **croner** for cron expressions | No Redis requirement; leases via `findOneAndUpdate`; idempotent handlers. *Alternative if Redis is approved: BullMQ.* |
| Rate limiting | **Own adapter**: Mongo store (default) / `rate-limiter-flexible` with Redis | Works multi-instance without new infra. |
| In-process cache | **lru-cache** | Roles/settings/theme hot config. |
| Email | **nodemailer** (SMTP; Mailpit in dev) and/or **resend**; **@react-email/components** templates | Provider adapter; templates as React. |
| UA parsing | **bowser** (MIT) | Avoids `ua-parser-js` v2's AGPL licence. |
| Bot filtering | **isbot** | Maintained bot UA list. |
| HyperLogLog | small in-house implementation (~120 lines, tested) | Serializable sketches stored in Mongo; existing npm packages are unmaintained. |
| Diff | **diff** (jsdiff) | Revision comparison. |
| Slugs | **@sindresorhus/slugify** | Unicode-aware transliteration. |
| Logging | **pino** (+ pino-pretty dev) | Fast structured JSON logs. |
| Error monitoring | **@sentry/nextjs** (optional, env-gated) | Standard for Next.js. |
| Search | MongoDB **Atlas Search** (`$search`) with **`$text` fallback** | Behind a `SearchProvider` interface; no extra service. |
| Testing | **vitest**, **@testing-library/react**, **mongodb-memory-server** (replica set mode), **playwright**, **msw** (outbound HTTP) | Fast unit/integration, real Mongo semantics incl. transactions, real browser E2E. |
| Lint / format | eslint (next config + `eslint-plugin-boundaries`), prettier | Module boundary enforcement. |

Deliberately **not** added: an ORM-on-ORM, a CSS-in-JS library, a state library (RSC + URL state + RHF suffice; TanStack Query only if a real need emerges), a separate search engine, Redis (until needed).

---

## 12. Security considerations

The full threat model goes into `SECURITY.md` in Phase 1. Key controls:

| Threat | Control |
|---|---|
| Broken access control (top risk) | Server-side `requirePermission` + policies + **scoped queries**; private resources 404; `defineAction` makes auth mandatory; authorization test matrix per role (§13). |
| XSS | Content stored as validated JSON and rendered via React; HTML blocks / custom sections sanitized on write **and** render; link/embed protocol + host allowlists; strict **CSP with nonces** (`script-src 'self' 'nonce-…'`; embeds via `frame-src` allowlist); SVG uploads disabled by default (or sanitized and served with `Content-Disposition: attachment`). |
| NoSQL injection | All inputs Zod-parsed to primitives; `strictQuery` (global `sanitizeFilter` is not used: it would also neutralise our own trusted operators; Zod parsing to primitives is the control); ObjectId validation; no user-controlled `$`-keys, field names or sort keys (sort is an enum). |
| CSRF | Server Actions Origin check; `SameSite=Lax` cookies; Origin check on mutating route handlers; no state changes on GET. |
| Session theft | Hashed tokens at rest, `__Host-` HttpOnly Secure cookies, rotation on privilege change, revocation on password change/suspension, session list UI. |
| Credential stuffing / brute force | Per-IP + per-account rate limits, progressive delays, lockout, uniform errors, login attempt monitoring + alerts; optional TOTP. |
| Uploads | Size limits, magic-byte sniffing, extension allowlist, re-encode images through sharp (drops payloads/EXIF), random object keys, separate media origin/bucket, no execution, `X-Content-Type-Options: nosniff`. |
| SSRF (link checker, embeds, OAuth, image fetch) | Outbound fetch helper: http/https only, DNS resolve + block private/loopback/link-local ranges, timeouts, size caps, no redirects to blocked ranges. |
| Analytics abuse | Payload size cap, schema allowlist, rate limits, bot filter; ingestion cannot write anything but events/sessions. |
| Secrets | Zod-validated env, never `NEXT_PUBLIC_` for secrets, `server-only` imports, no secrets in logs (pino redaction paths). |
| Data exposure | DTO mappers per audience (`toPublicAuthor`, `toAdminUser`); never return Mongoose docs to the client; internal ids for analytics never in public HTML. |
| Mass assignment | Services accept explicit Zod-typed inputs; models never receive `req.body` wholesale. |
| Audit | Append-only `auditLogs` (actor, action, target, before/after diff of sensitive fields, ip-truncated, request id). No update/delete API; optional TTL retention. |
| Headers | HSTS, CSP, `frame-ancestors 'self'`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`. |
| Dependencies | `npm audit` in CI, Renovate/Dependabot, lockfile committed. |

---

## 13. Testing strategy (per phase, not deferred)

- **Unit (Vitest):** permission/policy matrix (every role × every action, generated), workflow state machine (every transition), detectors (golden fixtures), HLL accuracy, slug/redirect logic, sanitizer policies (XSS payload corpus), editor schema validation, derive().
- **Integration (Vitest + mongodb-memory-server replica set):** services against real Mongo: transactions, indexes and unique constraints, rollup idempotency (run twice → same numbers), scheduled publish job, duplicate detection on seeded corpus.
- **E2E (Playwright):** the ten scenarios from the spec, plus sign-up/verify/reset, editor autosave/recovery, theme preview/publish.
- **CI gate:** typecheck, lint, unit, integration, build; E2E on main.
- Test data comes from factories plus a deterministic seed script. Dashboards show **empty states** with no data and never fake numbers. A separate, clearly labelled `npm run seed:demo` can generate *synthetic analytics for local development only*; it refuses to run when `NODE_ENV=production`.

---

## 14. Architectural bottlenecks identified up front

| # | Bottleneck | Mitigation in this design |
|---|---|---|
| 1 | Analytics writes competing with CMS on one cluster | Separate connection/DB from day one; batch ingestion; can move to own cluster. Beyond ~50–100M events/month, swap the event store for ClickHouse/Tinybird behind the same `AnalyticsStore` interface. |
| 2 | Dashboards scanning raw events | Forbidden by design: dashboards read only `analyticsAggregates`; real-time limited to 30 min. |
| 3 | Unique visitors over arbitrary ranges | HLL sketches per bucket, labelled as estimates. |
| 4 | Hot-document writes (view counters) | Counters written from rollups in batches. |
| 5 | Duplicate detection O(n) | MinHash + LSH band index → candidate lookup. |
| 6 | Post document growth | Revisions, comments, reactions, fingerprints in separate collections; bounded arrays only. |
| 7 | Background jobs on serverless | Job handlers are transport-agnostic: worker process (containers) or cron route (Vercel). Decision D1. |
| 8 | ISR/cache coherence across multiple self-hosted instances | Single instance or a shared Next `cacheHandler` (Redis) when scaling horizontally; documented in SETUP. |
| 9 | Runtime font customization vs `next/font` build-time | Curated font set. |
| 10 | Transactions require replica set | Docker single-node RS for dev; `MongoMemoryReplSet` in tests; Atlas in prod. |
| 11 | Editor schema evolution breaking stored content | `contentSchemaVersion` + migration functions; renderer supports N-1 versions. |
| 12 | `$text` search limits (no fuzzy, one index) | Atlas Search primary; `$text` fallback with clear capability flags. |
| 13 | Editor bundle size | Dynamic import, admin-only, lazy advanced extensions. |
| 14 | Per-request role lookups | In-process LRU + version counter invalidation. |
| 15 | Category moves cascading to descendants and posts | Materialized ancestors; transaction + background re-denormalization of posts' `categoryPathIds`; depth limit. |

---

## 15. Phased development roadmap

Each phase ends **buildable, tested, documented** (DEVELOPMENT_PROGRESS.md + relevant docs updated). Complexity: S < M < L < XL (relative effort).

| Phase | Scope | Exit criteria | Complexity |
|---|---|---|---|
| **1. Foundation** | `git init`; create-next-app (TS strict, App Router, src/); Tailwind v4; shadcn init + base theme; eslint (boundaries) + prettier; `env.ts`; Mongo connections (content + analytics); `withTransaction`; pino logger + request id; `AppError` + error boundaries; job queue skeleton + worker entry; storage/email/rate-limit adapter interfaces; docker-compose (Mongo RS, Mailpit, MinIO); Vitest + mongodb-memory-server + Playwright wiring; CSP/security headers; SETUP.md, SECURITY.md, API_DOCUMENTATION.md stubs | `npm run build`, `lint`, `typecheck`, `test` green; health route checks DB | M |
| **2. Auth & RBAC** | users, sessions, accounts, verificationTokens, loginAttempts; sign-up/in/out, verify email, reset password, session list & revoke; permission catalog, roles seed, policies, `defineAction`, `requirePermission`; suspension; create-super-admin script; optional OAuth (GitHub/Google) | Role × permission test matrix passes; brute-force limits tested | L |
| **3. Admin shell** | Sidebar (collapsible, permission-filtered), topbar, breadcrumbs, command-palette search, notifications bell (stub feed backed by real collection), profile menu; shared DataTable (server pagination/sort/filter, cursor-based), DateRangePicker, StatCard, chart wrappers, empty/skeleton/error states; overview page wired to real content counts (analytics tiles show empty state until Phase 9) | Responsive at 360–1920 px; a11y lint clean | M |
| **4. Content core** | posts, postRevisions, categories (tree, cycle prevention, ordering), tags; workflow state machine + settings; CRUD; revisions list/compare/restore; scheduling job; slug history → redirects; audit logging | Spec tests 1, 3, 4, 9 pass | L |
| **5. Rich text editor** | Schema + server validation + sanitizer; Simple & Advanced UIs; custom blocks; slash menu, drag handle; autosave + recovery + conflicts; preview; checks panel; SEO panel; revision UI integration; JSON→RSC renderer + Shiki; AI assistant interface (local default) | Editor tests (schema, sanitization corpus, autosave) pass | **XL** |
| **6. Authors & users** | Author profiles (slug, bio, expertise, socials, verification), user profile/prefs, author dashboard (own posts/stats placeholders bound to real queries), user dashboard (bookmarks, comments), admin user/author management, follow | Authors cannot reach others' data (tested) | M |
| **7. Public website & themes** | Theme engine (tokens, registry, six presets), homepage sections, listings (all/category/subcategory/tag/author/latest/trending/popular), article page (TOC, progress, share, related, prev/next), search (Atlas + fallback), caching + tag revalidation, preview mode | Lighthouse ≥ 95 perf/SEO/a11y on article page; spec test 10 | L |
| **8. Media & engagement** | Upload pipeline, variants, library UI (folders, search, filters, alt/captions, usage, unused detection); comments (nested, moderation states), likes, bookmarks, shares, newsletter subscriptions (double opt-in); notifications (in-app + email, preferences) | Spec test 7; upload fuzz cases | L |
| **9. Analytics engine** | Tracker, `/api/collect`, sessions, attribution, rollups + HLL, real-time, website/post/author analytics pages, comparisons, author score, campaigns, CSV export | Spec test 6; rollup idempotency; dashboards p95 < 300 ms on 10M seeded events | **XL** |
| **10. Moderation & quality** | Detector framework, spam/quality/duplicate detectors, fingerprints, scoring config UI, moderation dashboard + actions, reports, suspicious accounts, audit log viewer | Spec test 5; false-positive fixtures (common-topic articles not flagged) | L |
| **11. SEO & customization** | Metadata builders, JSON-LD (Article, Organization, Person, Breadcrumb, FAQ), sitemap index (chunked), robots manager, redirects manager (301/302, loop detection), broken-link checker job, internal link suggestions, SEO health report; theme customizer UI polish + layout builder (drag-order sections) | SEO health report on seeded content; structured data validates | M–L |
| **12. Production hardening** | Perf pass (bundle analysis, query explain plans, index review), security audit vs SECURITY.md, full E2E suite, Dockerfile + compose prod / Vercel config, backups, monitoring (Sentry, health, job metrics), final docs | All spec tests green; checklist signed off | M |
| *Optional* | `transactions` (UTR) module | Feature-flagged | S |

### Module complexity estimate

| Module | Complexity | Main risk |
|---|---|---|
| Public website | L | Theme flexibility vs performance |
| Authentication | L | Security correctness |
| Admin dashboard shell | M | Consistency across many pages |
| User management | M | Rank/escalation rules |
| Author management | M | Data scoping |
| Content management (workflow, revisions) | L | State machine + live/working copies |
| Rich text editor | **XL** | Custom nodes, validation, renderer parity |
| Categories | M | Tree moves, cycles |
| Media | L | Secure processing pipeline |
| Comments | M | Nesting + moderation states |
| Content moderation | L | Workflow + audit completeness |
| Spam detection | M | Tuning, false positives |
| Duplicate detection | L | LSH correctness, boilerplate |
| Website analytics | **XL** | Volume, correctness, privacy |
| Post analytics | M (on top of engine) | Comparisons |
| Author analytics | M | Fair scoring |
| SEO management | M | Breadth of features |
| Themes & templates | L | Registry design, preview |
| Notifications | M | Fan-out, preferences |
| Audit logs | S | Coverage discipline |
| System settings | S–M | Typed, versioned settings |
| Search | M | Two providers |

---

## 16. Confirmed decisions (2026-12-16) and their impact

| ID | Decision | Confirmed |
|---|---|---|
| D1 | Deployment target | **Vercel, free (Hobby) plan** |
| D2 | Authentication | **Own secure login (email/username + password, DB sessions). No email verification, no OTP/2FA, no OAuth.** |
| D3 | MongoDB hosting | **MongoDB Atlas** |
| D4 | Redis | **No** |
| D5 | Sites | **Single site** |
| D6 | Package manager | **npm** |
| D7 | Article permalinks | **`/content/[slug]`** |

### 16.1 Impact of D1 — Vercel Hobby

Hobby constraints we design around: no long-running processes; Vercel Cron limited to **once per day** per job; request body limit **4.5 MB**; bounded function duration; read-only filesystem; Hobby is licensed for **non-commercial** use (moving to Pro later changes only config, not code).

| Area | Original design | Revised design |
|---|---|---|
| Worker process | Separate `src/worker` process | **Removed.** Job handlers stay transport-agnostic and run via (1) `after()` for post-response work (sends, analysis, revalidation), (2) `POST /api/cron/tick` — drains due jobs in **chunks that finish in < 10 s** — triggered by the daily Vercel Cron **plus** an optional free external pinger (cron-job.org / GitHub Actions schedule) every 1–5 min, and (3) **opportunistic catch-up**: `/api/collect` and admin page loads kick `tick` via `after()` when the job watermark is stale (lease-guarded so only one runs). |
| Scheduled publishing | Worker flips status at `scheduledAt` | **Correct without any cron:** the `live` snapshot is written when a post is scheduled; public queries select `status ∈ {published, scheduled} AND live.publishedAt ≤ now`. Listing pages use a short cache lifetime (60 s); the next tick flips status to `published`, revalidates tags and sends notifications. |
| Analytics roll-ups | Every 5 min by worker | Run by `tick` (pinger/opportunistic); dashboards check the watermark and **compute the not-yet-rolled tail from raw events on demand** (bounded to the last few hours), so numbers are never stale even if no pinger is configured. |
| Media upload | Streamed through `/api/upload` | **Direct-to-storage presigned upload** (bypasses the 4.5 MB limit) into a quarantine prefix → `finalize` action re-validates magic bytes/size, generates variants with sharp, moves to public prefix; anything never finalized is purged. Storage: **Cloudflare R2** (S3 API, free tier, no egress fees) recommended; Vercel Blob as alternative. Decided in Phase 8. |
| Local dev infra | docker-compose (Mongo RS, Mailpit, MinIO) | **Not required.** Dev uses an Atlas dev database (or a local replica set if preferred); tests use `mongodb-memory-server` replica set; email uses a console adapter in dev; storage uses a local-FS adapter in dev. |
| DB connections | Cached global connection | Same, plus `attachDatabasePool` from `@vercel/functions` so idle pooled connections are released correctly when functions suspend; small `maxPoolSize`. |
| Caching | Next cache + tags | Unchanged — Vercel provides a shared cache, so the multi-instance coherence bottleneck (§14 #8) disappears. |

### 16.2 Impact of D2 — no verification / OTP

- Removed: email verification flow, `verificationTokens` for verification, TOTP, OAuth (`accounts` collection, `arctic`).
- Sign-up is open or invite-only (setting, default **invite-only for staff roles; open for registered users** with stricter rate limits, honeypot and time-to-submit checks since there is no email confirmation).
- **Password reset without email:** self-service email reset is not offered (an unverified email address cannot safely receive reset links). Instead: (a) logged-in users change their password (current password required); (b) an Admin/Super Admin generates a **single-use, 30-minute reset link** for a user and hands it over out-of-band (hashed token, audited, revokes all sessions on use); (c) a CLI `npm run reset-password` for the Super Admin.
- Everything else in §5.1 stands: Argon2id, hashed session tokens, `__Host-` cookies, session list/revocation, login-attempt monitoring, progressive lockout, uniform errors.
- Email (notifications, newsletter double opt-in) remains an optional adapter. Because account emails are unverified, account-notification email is **off by default** and can be enabled per user.

### 16.3 Impact of D3/D4 — Atlas, no Redis

- Atlas Search is the primary search provider (the `$text` fallback stays for tests/local).
- To also fit the **free M0 tier** if used: no `$merge`, `$function`, `$where` or server-side JS in pipelines (roll-ups write via app-side `bulkWrite` replace-upserts); raw analytics retention defaults to **30 days** with compact event documents (aggregates kept); ≤ 3 Atlas Search indexes. A larger tier only raises limits.
- Rate limiting, job queue and hot-config cache are Mongo-backed / in-process — no Redis anywhere.

### 16.4 Impact of D7

Article URLs are `/content/[slug]`; listing at `/content`; categories `/category/[...path]`, tags `/tag/[slug]`, authors `/author/[slug]`. Slug changes create 301s within `/content/*`.

### 16.5 Findings from Phase 1 (Next.js 16.5)

- **Cache Components is on** (`cacheComponents` + `partialPrefetching`). Caching uses `'use cache'` + `cacheTag`/`cacheLife`, invalidated with `revalidateTag`/`updateTag`. Reading cookies/headers must sit behind `<Suspense>`. Authorization checks are never cached (`'use cache: private'` is not used for permission decisions).
- **Middleware is now `proxy.ts`** — used only for optimistic redirects and per-request CSP nonces; never for authorization.
- **CSP split:** nonces force dynamic rendering, so public (static/cached) pages get a header-based baseline CSP from `next.config.ts`; `/admin` and `/account` (dynamic anyway) get a strict nonce CSP from `proxy.ts` in Phase 3.
- **Durable jobs option:** Next.js now documents the Workflow SDK (Vercel Workflow) for durable background work (`sleep` until a date, retries). It could replace the cron/pinger setup for scheduled publishing. To be evaluated in Phase 4 against Hobby-plan limits/pricing before adopting; the Mongo queue stays the baseline.
- **Global `sanitizeFilter` is not enabled** (it would neutralise our own trusted operators); NoSQL-injection defense is Zod parsing to primitives at every boundary.

### 16.6 Findings and conventions from Phase 2

- **Module public entries** (lint-enforced): `@/modules/<m>` (server API, `server-only`), `@/modules/<m>/shared` (pure, client- and proxy-safe: types, Zod schemas, constants), `@/modules/<m>/actions` (Server Actions), `@/modules/<m>/components/*` (UI). Everything else in a module is private.
- **`sessions` is its own module** so `auth` (sign-in) and `users` (suspension revokes sessions) can both depend on it without a cycle. Dependency order: `rbac`, `audit`, `sessions`, `settings` → `users` → `auth` → `server/actions`.
- **Actor passing:** services take an explicit `Actor` (built by the auth DAL) and never read cookies. The same service functions serve Server Actions, scripts and tests.
- **`defineAction` access is mandatory and explicit:** `{ public: true }`, `{ authenticated: true }` or `{ permissions: [...] }`. A test imports every `src/modules/*/actions.ts` and fails if any export bypasses the wrapper.
- **Cache Components + auth:** `getAuth()` calls `connection()` first. User state is never prefetched or prerendered, and reading the clock afterwards is safe. In-process TTL caches (roles, settings) use `performance.now()` because Next guards `Date.now()` during prerender/prefetch.
- **Role/settings cache coherence:** 30 s per instance. Permission *grants and removals* propagate within 30 s across instances; suspensions are immediate (sessions are deleted).
- **Cookie refresh:** Server Components cannot set cookies, so `proxy.ts` (matcher `/admin`, `/account` only) re-issues the session cookie's max-age while the DB session slides server-side.
- **Argon2 cost in tests:** production parameters are used in tests too (~50–100 ms per hash), so the integration suite takes ~40 s. Accepted for fidelity.

### 16.7 Findings and conventions from Phase 3

- **Nonce CSP needs per-request rendering.** Next's docs state Partial Prerendering is incompatible with nonces. `/admin` and `/account` layouts therefore read the session at the top (outside Suspense) and export `instant = false`, so these areas have no static shell. Verified end to end: every `<script>` carries the request's nonce, there are no violations, and Server Actions work. Public pages keep the static baseline policy.
- **Guards at three levels:** proxy (optimistic cookie check), layout (UX: redirect or "No dashboard access"), and each page (`requireAdminPage`) plus each query function (permission check). Layouts and pages render independently, so only the latter two are security boundaries.
- **`dashboard.access` permission** instead of a rank threshold, so custom roles (later) can be given the dashboard explicitly.
- **Admin tables are URL-driven server components:** filters, sort and keyset cursors live in the URL, are parsed leniently with Zod, and tables render on the server with plain links (they work before hydration). Keyset pagination sorts on `(field, _id)` and only allows non-null sort fields.
- **Dates:** dashboard ranges are whole UTC days and labelled "UTC" until per-site time zones arrive with analytics (Phase 9). Display formatting uses a fixed locale and UTC so server and client render identical text; relative times switch in after hydration.
- **Charts** follow one convention (`src/components/shared/charts`): single-hue series from the validated reference palette with separate light/dark steps, ≤24 px columns with 4 px rounded tops, hairline grid, hover tooltip, and a table view for every chart.
- **Card titles** render as `h2` where a card starts a page section (`<CardTitle as="h2">`), for screen-reader navigation.
- **shadcn's `CommandDialog`** (this version) does not include the `Command` root; wrap its content in `<Command>` or opening it crashes.

### 16.8 Findings and conventions from Phase 4

- **Working copy vs public copy.** A post's top-level fields are what editors change; `live` is what readers get, written only by *publish* (now) or *schedule* (later). Saving never touches `live`, so editing a published post is safe: the change waits in `draft` (for authors) until it passes the workflow again. The editor shows "Readers see an earlier version" when `live.revisionId ≠ headRevisionId`.
- **Workflow as a pure function** (`src/modules/posts/workflow.ts`): `allowedActions(post state, actor, settings)` is the single source of truth, used by the service (enforcement) and the editor (which buttons to show). Default (`requireReview` on):

  | From | Action | To | Who |
  |---|---|---|---|
  | draft, rejected | submit | pending_review | owner with `post.submit` |
  | pending_review | withdraw | draft | owner, or `post.update.any` |
  | pending_review | approve / reject (note required) | approved (published if `publishOnApprove`) / rejected | `post.review`, not the owner |
  | approved | publish | published | owner, `post.publish.any` |
  | draft, rejected, pending_review, published | publish | published | `post.publish.any`, or owner with `post.publish.own` (or any author when review is off) |
  | as *publish*, if not live yet | schedule | scheduled | `post.publish.any`, or owner with `post.schedule` |
  | scheduled | unschedule | approved | owner, `post.publish.any` |
  | draft, rejected, approved, published | archive | archived | owner with `post.update.own`, `post.publish.any` |
  | archived | unarchive | draft | same |
  | live or in review | flag (reason required) | flagged | `moderation.decide` |
  | flagged | unflag | the status before the flag | `moderation.decide` |

  Content edits: owners in draft/rejected/approved/published (approved and published fall back to draft); `post.update.any` in any state except scheduled/archived (keeps the status). Delete (trash): `post.delete.any`, or the owner for a never-published draft.
- **Scheduling without a timely cron.** Scheduling writes `live` with the future `publishedAt`; public queries require `live.publishedAt ≤ now`, so the post appears at the exact time on any plan. The `posts.publishScheduled` job (and a sweep in every cron tick, and a check before every transition) only *records* it: status → published, audit entry, author notification. On Hobby the record may lag up to a day; readers never notice. **Vercel Workflow** (§16.5) was evaluated for this and not adopted: correctness no longer depends on when anything runs, so a durable-execution dependency would add cost and moving parts for no reader-visible gain. Revisit when timely notifications matter (Phase 8).
- **Categories resolved at query time.** Posts store one `categoryId`; "this category and its subcategories" is `categorySubtreeIds()` (one indexed query on `ancestors._id`), names come from the category documents at read time. This avoids denormalized paths/snapshots on posts that every category move would have to rewrite.
- **Taxonomy deletes are orchestrated in the action**, inside one transaction: the posts module moves or unlinks posts, then the categories/tags module deletes. Modules never write each other's collections.
- **Revisions** are snapshots written only when recorded content changes (stable hash), so pressing Save twice or round-tripping the body creates nothing. Workflow events are in the audit log and editorial notes instead. Restore adds a revision. Compare = changed fields + jsdiff word diff of the plain text.
- **Slugs.** The public URL changes only when a post is (re)published with a new slug; then a 301 `old → new` is recorded and redirect chains are collapsed. Trash keeps the slug reserved. Slugs used by redirects to other posts are refused.
- **Body input until Phase 5** is a plain-text box converted to the document format (`## `/`### `/`#### ` headings, blank-line paragraphs). Storage, derived fields (word count, reading time, TOC, links) and the renderer already use the final document model, so the rich editor replaces only the input.
- **Cache Components and data access:** any DB query must come after something request-bound (`getAuth()`/`requireAdminPage()`, or `connection()`): the MongoDB driver reads the clock, which Next rejects during prerendering. Start guards *before* `Promise.all` with queries. The interim public post page awaits `connection()` inside its Suspense boundary; see SECURITY.md for its status-code limitation (fixed with caching in Phase 7).
- **Ownership** is by author profile (`posts.authorId` vs `actor.authorId`). The profile is created on a user's first post and linked on the user; the auth DAL reads the user on every request, so the next request sees it.

### 16.9 Findings and conventions from Phase 5

- **What the editor is.** `src/editor/` holds one set of definitions used by the browser editor, the server validator and the renderer: `document.ts` (strict Zod schema, normalizer, derived fields), `extensions.ts` (TipTap nodes: StarterKit incl. link/underline, text align, tables, and custom `callout`, `embed`, `htmlBlock`), `embed.ts` (provider allowlist and URL parsing), `sanitize.ts` (htmlBlock policy), `validate.ts` (server entry `prepareDocument`), `render.tsx` (+ `highlight.ts`, `embed-facade.tsx`), `rich-editor.tsx` + `slash.ts` (the client editor), `analysis.ts` and `assistant.ts` (checks, local writing assistant). `tests/unit/editor-schema.test.ts` fails if the TipTap schema and the Zod schema drift apart.
- **Content schema version 2** is a superset of version 1 (older stored documents stay valid). New blocks: code block (language allowlist), horizontal rule, callout (tones), table (header cells, colspan/rowspan), video embed (YouTube/Vimeo), custom HTML; new marks: underline, strike; text alignment on paragraphs and headings.
- **Save pipeline (`prepareDocument`).** normalize editor JSON to the canonical stored form (default attributes stripped, marks in a fixed order, a lone empty paragraph = empty document) → strict Zod validation → sanitize every `htmlBlock` → require `post.htmlBlock` for new or changed blocks (an author may keep a block an admin added) → check against the ProseMirror schema built from the same extensions. Used by create, update and autosave; restore reuses already-validated documents. The legacy plain-text `body` input still works; `doc` wins when both are sent.
- **Rendering.** Still no HTML strings except the re-sanitized `htmlBlock`. Code is highlighted on the server with Shiki token output (CSS variables for light/dark) turned into React spans: no client JS and no `dangerouslySetInnerHTML`. Embeds are stored as provider + id and shown as a click-to-load facade; nothing is requested from YouTube/Vimeo until the reader clicks. CSP `frame-src` allows only `youtube-nocookie.com` and `player.vimeo.com`.
- **Editor UX.** Simple and Advanced modes share the schema and differ in UI only (Advanced adds code, divider, callout, embed, table operations, drag handle, H4, justify; custom HTML only with `post.htmlBlock`). The mode is stored per user (`users.preferences.editorMode`, `setEditorModeAction`). The slash menu is `@tiptap/suggestion` with a React popup. The editor is client-only (`next/dynamic`, `ssr: false`).
- **Autosave** (2 s after the last change, at least every 30 s while typing) writes one recovery draft per (post, user) to `postAutosaves` (30-day TTL). It is not a revision, is never public, passes the same validation as a save and is visible only to its owner. Opening the post offers *Restore* / *Discard*; a successful save clears it. If the post was changed after the draft began, the banner says so.
- **Conflicts.** Saves still carry `baseVersion`. On `CONFLICT` the editor keeps the author's text and offers *Compare* (word diff against the latest saved version), *Discard mine and load the latest*, or *Keep mine and overwrite*. The edit form is no longer remounted when the post version changes (a server action that revalidates would have discarded the open conflict); it follows the server state only while it has no unsaved edits.
- **Checks, SEO and writing panels** update live from the form: word count and reading time, heading order, excerpt/category/tags, SEO title and description length, focus keyword in title and body, links; a search-result preview; Flesch readability and frequent words. `WritingAssistant` has a local implementation; grammar, rewrite and summarize report "unsupported" instead of pretending.
- **Deferred from Phase 5 (decided):** images, figures and galleries (media library, Phase 8); the internal-link picker (needs public lookup, Phase 7); embeds beyond YouTube/Vimeo; an IndexedDB mirror of the autosave (server autosave only); forcing Simple mode per role; an in-editor preview with the public theme (the Preview button switches the editor to a read-only article view; the themed preview arrives with Phase 7).

### 16.14 Findings and conventions from Phase 10
- **Pipeline as built:** post saved/transitioned → `moderation.analyzePost` job (enqueued with a dedupe key, drained in `after()`; the daily cron is the backstop) → fingerprint + duplicate search → detectors → `spamDetections` row (one per content version) → per-queue `moderationReports` item when that queue's sub-score reaches the review threshold, cleared automatically when a re-analysis no longer finds the problem. Comments are screened synchronously before they go live.
- **Signals, not verdicts:** each signal has a code, severity (0–1), weight (points), a plain explanation and optional evidence. Score = clamp(Σ weight × severity, 0, 100); bands from the configured thresholds. Wording never claims content is machine-written.
- **Queues:** duplicates, spam & quality (both from analysis), reader reports, suspicious accounts (live aggregate). One open system item per subject and queue and one open report per user and subject are enforced by partial unique indexes.
- **Decisions** (dismiss, false positive, handled, escalate, mark comment as spam) write the item update, an immutable `moderationActions` row and the audit entry in one transaction. Approving or rejecting a post stays in the post workflow.
- **Cycles avoided:** posts never import moderation (they enqueue by job name); comments import only the pure screening API; moderation reaches comments through lazy imports.
- **Cleanup:** `enqueueJob` now registers all job handlers on first use, so web processes can enqueue jobs the cron route later runs.

### 16.13 Findings and conventions from Phase 9
- **Pipeline as built:** `/t.js` → `POST /api/collect` (≤16 KB, strict Zod, bots/DNT/GPC/foreign origins dropped with a silent 204, per-IP rate limit) → `analyticsEvents` (idempotent upsert on `eventId`) and `analyticsSessions` → daily `analyticsAggregates` (one row per day × dimension × key; replace-on-recompute) → dashboards. Dimensions: site, page, post, author, category, source, referrer, campaign, device, country, search.
- **Where the data lives:** the `analytics` connection (falls back to the content database when `ANALYTICS_MONGODB_URI` is not set). Raw events and sessions expire after 180 days (TTL); aggregates stay.
- **Post attribution is server-side:** the path is resolved to a *public* post; the client never sends post, author or category ids.
- **Server events:** likes, bookmarks and comments are recorded by their services (`recordServerEvent`), never by the browser.
- **Metrics:** bounce = one page view and under 10 s engaged; engaged = 10 s engaged, 2+ page views or an action; completion = scrolled 90% with active time ≥ 40% of the reading time (min 10 s). Active time counts only while the tab is visible and the reader recently interacted.
- **Cache Components:** the tracker is a plain script tag on public pages; nothing in the cached article depends on analytics.
- **Deferred (decided):** HLL sketches, consent cookie, hourly/monthly grains, author score. The design in §7 remains the target.

### 16.12 Findings and conventions from Phase 8
- **Storage.** `StorageAdapter` gained a `mongo` driver (`storageBlobs`). `lean()` returns BSON `Binary` for Buffer fields, so reads convert it. Presigned S3/R2 uploads were deferred: they need credentials this deployment doesn't have, and 4 MB covers blog images.
- **Pipeline.** Server Action (FormData) → size check → magic-byte format sniff → sharp decode (`limitInputPixels` 40 MP) → EXIF-rotate → resize to ≤3 widths → WebP → store → `media` row. Failures after writing remove the written objects. Same bytes from the same user return the existing row.
- **Delivery.** `/media/[id]/[width]` serves the nearest stored variant with `immutable` caching, `nosniff` and a sandboxed CSP. Keys are `media/<id>/<width>.webp` (generated, never user text).
- **Posts and media.** The `image` block holds `mediaId`, alt, caption and dimensions only (never a URL). `deriveContent` collects `mediaIds`; saving checks they exist. `featuredMediaId` is not part of revisions (like `source`). Dependency direction: posts → media; media actions call posts for usage counts, so the two never import each other's service layer in a cycle.
- **Engagement.** `reactions` (likes, bookmarks) and `comments` act only on posts `getPublicPostRefs` says are public now. The article page renders them in a Suspense boundary after the cached article, so the cache never contains visitor-specific data; widgets fetch their state through public Server Actions.
- **Comment states.** `pending → published | rejected | spam`; users see their own pending comments; removed comments with replies stay as placeholders. Moderation changes are audited and the commenter is notified in-app.

### 16.11 Findings and conventions from Phase 7
- **Themes:** `ThemeConfig` is validated JSON only (see SECURITY.md). Colours become CSS variables (`css.ts`); text colour on the primary is computed for contrast (`readableOn`). Layout choices are enums mapped to components.
- **Public caching:** `src/site/data.ts` holds `'use cache'` loaders. Tags: `theme`, `posts`, `taxonomy`, `authors`. Actions call `updateTag` (read-your-writes). Loaders are called after `await connection()` because the DB driver reads the clock; the current minute is passed in so time-dependent results expire each minute. The minute window ends at the minute's last millisecond, so a post published at 12:00:30 is visible to a request at 12:00:40.
- **Search:** `$text` index `public_search` over `live.title`, `live.excerpt`, `liveText` (`default_language: none`). Atlas Search can be swapped in behind `searchPublicPosts`.
- **Pagination:** keyset via `?before=<ISO date>`; no page numbers, no deep skips.
- **Preview:** `/api/theme-preview?mode=on|off` toggles `draftMode`; `SiteFrame` renders the draft only if the user also has `theme.edit`.
- **Route group:** public pages live in `src/app/(site)` with a shared layout (`SiteFrame` inside Suspense).

### 16.10 Findings and conventions from Phase 6

- **Scope.** Delivered: editable author profiles (bio, topics, social links, slug), admin author management with verification, the author dashboard ("My writing"), user preferences (editor mode) and following. **Deferred to Phase 8** (they need the engagement features): the user dashboard's bookmarks and comments. Avatars and covers wait for the media library (Phase 8); per-author permission overrides and job-maintained author stats are not built (stats are computed from posts on demand, which is cheap per author and always correct).
- **Where things live.** `authors` owns profiles (and the follower counter field); `follows` owns the follow relation and calls `adjustFollowerCount` so no module writes another's collection. Post figures for an author live in the posts module (`getAuthorPostStats`), because authors cannot import posts (posts already imports authors).
- **Public pages.** The public author page and follow button need the themed site (Phase 7); the follow service and `/account/following` are ready for it. Changing an author slug has no URL consequences yet; when author pages exist (Phase 7) a slug change must record a redirect like post slugs do.
- **Self vs admin edits.** The same form and schema serve both; the action decides (`updateOwnAuthorProfileAction` takes no id, `updateAuthorAction` takes one), and each service function checks its own permission.
- **No placeholder data.** The author dashboard and admin author pages show only values computed from the database; analytics tiles are described as arriving in Phase 9 rather than faked.

### 16.15 Findings and conventions from Phase 11

- **Pure cores, thin services.** JSON-LD (`lib/jsonld.ts`), sitemap XML (`lib/sitemap.ts`), SEO health rules (`modules/seo/health.ts`), redirect rules (`modules/redirects/rules.ts`) and the address guard (`server/ssrf.ts`) are pure and unit-tested; services only gather data and persist.
- **Sitemaps are routes, not `sitemap.ts`.** Route handlers give a real index plus chunks (`/sitemaps/0.xml` = site pages, `1..n` = articles, 5 000 URLs each) and are testable without the metadata-file conventions.
- **Redirect resolution** lives in a catch-all page under `(site)`. Real routes always win, so a redirect cannot hide a page. Post-slug redirects (Phase 4) still resolve inside the article route.
- **The health report is computed on demand** from the live copies (bounded to 2 000 articles) plus the last link-check results; nothing is cached or stored, so it cannot go stale.
- **Link check** results live in `seoLinkChecks` (one row per URL, replaced each run) with one `kind: "run"` row recording when the last run finished, so an empty site is not rechecked on every cron tick.
- **Lint note:** `@next/next/no-html-link-for-pages` treats any path as a page once a catch-all exists; the one plain anchor to the `/api/theme-preview` route handler carries a justified disable comment.

### 16.16 Story Importer (I1–I5)

- **A separate module, reusing the post pipeline.** `src/modules/importer` fetches, extracts and records; drafts are made by `createPost` (validation, revisions, audit, taxonomy counts), duplicates by the moderation fingerprints, storage by the shared adapter. The importer never writes the `posts` collection itself.
- **Adapters per source kind.** `wayback` (fetches the `id_` raw capture, reports snapshot changes, archived redirects and missing captures as choices) and `live` (only for profiles that allow it). Both go through `safeFetch`, which validates every hop and checks DNS answers at connect time with an undici `Agent` lookup hook.
- **Extraction is a pure pipeline** (`extract/`): parse (linkedom) → classify (redirect, for sale, empty, ad-only, archive error) → clean (furniture, link-dense blocks, wrapper chains) → candidates (profile selectors, Readability, JSON-LD `articleBody`, text density) → choose (longest consistent result, agreement raises confidence) → trim title/byline lines → integrity warnings. It is unit-tested against fixture pages and hostile inputs.
- **Provenance lives on the post, decided by the importer.** Posts store `provenance{importId, rightsStatus, publishable}` and only enforce `publishable` (in `makeLive`); the importer owns the meaning of rights statuses. This keeps the dependency one-way (importer → posts) while the guard cannot be bypassed by any publishing path.
- **Series and content warnings are post fields**, revisioned and published like the rest of the working copy, so they follow the normal workflow (editing them on a published post changes the site only on republish).
- **Preview** (`/admin/posts/[id]/preview`) renders the working copy with the same article parts as the public page (`site/components/article-parts.tsx`), so the two cannot drift.
- **AI assistance was deferred** by decision; nothing in the importer calls a model.
