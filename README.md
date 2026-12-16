# Blog CMS & Publishing Platform

A customizable blog CMS with an admin dashboard, editorial workflow, rich-text editor, first-party analytics, moderation and duplicate detection. Built with Next.js 16 (App Router, Cache Components), TypeScript, Tailwind CSS v4, shadcn/ui and MongoDB Atlas, and deployed on Vercel.

**Status:** Phases 1–6 complete (foundation, authentication & roles, admin dashboard shell, content core: posts, workflow, scheduling, revisions, categories, tags, rich text editor, author profiles and following). See [DEVELOPMENT_PROGRESS.md](DEVELOPMENT_PROGRESS.md).

| Document | Contents |
|---|---|
| [SETUP.md](SETUP.md) | Local setup, scripts, deploying to Vercel |
| [ARCHITECTURE.md](ARCHITECTURE.md) | System design, modules, decisions, roadmap |
| [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md) | Collections, indexes, ER diagram |
| [API_DOCUMENTATION.md](API_DOCUMENTATION.md) | HTTP endpoints, error format, jobs |
| [SECURITY.md](SECURITY.md) | Implemented controls and known limitations |
| [DEVELOPMENT_PROGRESS.md](DEVELOPMENT_PROGRESS.md) | Phase status, decisions log, tests |

Quick start: `npm install`, `cp .env.example .env.local` (fill it in), then `npm run dev`.
