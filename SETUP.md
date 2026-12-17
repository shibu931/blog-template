# Setup

## Requirements

- Node.js **24+** and npm 11+
- A **MongoDB Atlas** cluster (the free M0 tier works for development). Transactions require a replica set, which every Atlas cluster is.
- Optional: a Vercel account (Hobby plan) for deployment.

No Docker, Redis or other services are needed.

## 1. Install

```bash
npm install
npx playwright install chromium   # only needed for end-to-end tests
```

## 2. Configure the environment

```bash
cp .env.example .env.local
```

Fill in at least:

| Variable | How to get it |
|---|---|
| `MONGODB_URI` | Atlas → Database → Connect → Drivers. Create a dedicated database user with readWrite on `blog` and `blog_analytics`. Add your IP (and, on Vercel, `0.0.0.0/0` or Vercel's IP ranges) to the Atlas network access list. |
| `CRON_SECRET` | `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"` |
| `AUTH_SECRET` | Same command, a different value. Keys the hashes of IPs and login identifiers. |
| `APP_URL` | `http://localhost:3000` locally; your production URL on Vercel. |

All variables are validated by [src/env.ts](src/env.ts). The server refuses to start with a clear list of invalid names (values are never printed).

## 3. Create indexes

```bash
npm run db:sync-indexes
```

`autoIndex` is disabled in production, so run this after any schema change, against each environment's database. Phase 4 adds the `authors`, `categories`, `tags`, `redirects`, `posts` and `postRevisions` collections: run it again when upgrading an existing database. (No new permissions in Phase 4, so `npm run seed` is not needed for the upgrade.)

## 4. Seed roles and create the first Super Admin

```bash
npm run seed
npm run create-super-admin -- --email you@example.com --username you --name "Your Name"
```

Re-run `npm run seed` after every upgrade that adds permissions (Phase 3 added `dashboard.access`); it updates system roles in place.

The second command prints a single-use link (valid 30 minutes) to set the password. No password is ever typed on the command line. If an admin loses their password, another admin can issue a reset link, or run `npm run user:reset-password -- --user <email|username>`.

## 5. Run

```bash
npm run dev          # http://localhost:3000
```

Health check: <http://localhost:3000/api/health> → `{"status":"ok", ...}` when both databases are reachable.

## Scripts

| Script | Purpose |
|---|---|
| `npm run dev` | Development server (Turbopack) |
| `npm run build` / `npm start` | Production build / serve |
| `npm run typecheck` | `next typegen` + `tsc --noEmit` |
| `npm run lint` | ESLint (incl. module-boundary rules) |
| `npm test` | Unit + integration tests (Vitest, in-memory MongoDB replica set — no Atlas needed) |
| `npm run test:e2e` | Playwright against a production build |
| `npm run check` | typecheck + lint + test + build (run before committing) |
| `npm run db:sync-indexes` | Create/drop indexes to match schemas (`--no-drop` to only create) |
| `npm run seed` | Idempotent: permission catalog + system roles |
| `npm run create-super-admin -- --email … --username … --name …` | Bootstrap the first Super Admin (refuses if one exists) |
| `npm run user:reset-password -- --user <email\|username>` | Print a single-use reset link (recovery) |

The first `npm test` downloads a MongoDB binary (~100 MB) into the user cache.

## Deploying to Vercel (Hobby)

1. Import the repository in Vercel. Framework preset: Next.js. No build settings to change.
2. Set the environment variables from `.env.example` for Production (and Preview if used). Use a **separate Atlas database** for Preview.
3. Deploy, then run `npm run db:sync-indexes`, `npm run seed` and `npm run create-super-admin -- …` once against the production database (from your machine with the production `MONGODB_URI`, `APP_URL` and `AUTH_SECRET`).
4. **Background jobs.** `vercel.json` schedules `/api/cron/tick` once per day (the Hobby maximum). For timely job processing (scheduled publishing notifications, analytics roll-ups, content analysis for the moderation queue), add a free external pinger that calls it every 1–5 minutes:
   - cron-job.org: URL `https://<your-domain>/api/cron/tick`, method GET, header `Authorization: Bearer <CRON_SECRET>`.
   - Correctness does not depend on the pinger (see ARCHITECTURE.md §16.1); it only affects freshness.

Hobby plan notes: non-commercial use only; request bodies are limited to 4.5 MB (uploads are limited to 4 MB for that reason); the filesystem is read-only, so `STORAGE_DRIVER=local` is development-only. **On Vercel set `STORAGE_DRIVER=mongo`**: images are then stored in your Atlas database (collection `storageBlobs`), which needs no extra service. Mind the Atlas free-tier size (512 MB): each upload stores up to three WebP variants.

## Moderation (Phase 10)

No extra services or environment variables. Content analysis runs right after a post is saved or submitted (in the same serverless invocation, after the response) and, as a backstop, in the cron tick. After deploying, review the defaults in **Admin → Moderation → Rules** (review from 35, high priority from 70, near-duplicate similarity 70%). Run `npm run db:sync-indexes` once so the new collections get their indexes (the unique indexes that keep reports from duplicating are required).

## SEO (Phase 11)

No extra services or environment variables. Set `APP_URL` to your public address: sitemap, canonical and structured-data URLs are built from it. Run `npm run db:sync-indexes` once for the `seoLinkChecks` collection. Submit `https://<your-domain>/sitemap.xml` to the search engines you care about. While testing on a public URL, switch indexing off in **Admin → SEO** (robots.txt then disallows everything). The link check runs from the cron tick at most once a day; use **Check links now** to queue one earlier.
