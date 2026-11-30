# Boardy

An open-source, self-hostable, real-time collaborative whiteboard. Sticky notes, shapes,
connectors, frames and images on an infinite canvas, with live cursors, organised into team
workspaces.

> **Status: rewrite in progress.** Boardy is moving from a Next.js + Convex + Clerk +
> Liveblocks prototype to a fully open stack (FastAPI + PostgreSQL + Yjs). See the
> [architecture doc](docs/ARCHITECTURE.md) and the milestones below.

## Stack

| Part | Tech |
|------|------|
| Frontend | Next.js, React, Tailwind, shadcn/ui, TanStack Query, Yjs (`frontend/`) |
| Backend | FastAPI, Tortoise ORM + Aerich, PostgreSQL, Redis, APScheduler (`backend/`) |
| Realtime | Yjs CRDT over FastAPI WebSockets, persisted to Postgres |
| Storage / email | Any S3-compatible bucket (SeaweedFS in dev, from M3) · SMTP or Resend (Mailpit in dev) |

## Quick start

Requirements: Docker with Compose v2.

```bash
docker compose up --build
curl http://localhost:8000/health      # → {"status":"healthy", ...}
```

| Service | URL |
|---------|-----|
| Web app | http://localhost:3000 |
| API | http://localhost:8000 (docs per sub-app: `/users/docs`, `/core/docs`, `/utils/docs`) |
| Mailpit (dev email) | http://localhost:8025 |

Already running Postgres or Redis locally? Copy `.env.example` to `.env` and change
`POSTGRES_PORT` / `REDIS_PORT`.

Sign up at http://localhost:3000/register. Verification and invite emails land in Mailpit.
GitHub/Google sign-in appears once you set their client IDs in the root `.env` (see `.env.example`).

## Repository layout

```
backend/    FastAPI service (see backend/README.md)
frontend/   Next.js app
docs/       architecture + design docs
.claude/context/   living project context (schema, API, decisions, changelog)
```

## Roadmap

| Milestone | Scope | Status |
|-----------|-------|--------|
| M0 | Monorepo, backend skeleton, compose, CI, licence | ✅ done |
| M1 | Accounts (email + GitHub/Google), workspaces, invites, boards CRUD/search/favourites | ✅ done |
| M2 | Realtime canvas: shapes, text, notes, pen, select/resize, layers, undo/redo, presence → **v0.1** | ✅ in review |
| M3 | Connectors, frames, image upload, board sharing roles + links → v0.2 | next |
| M4 | Comments, templates, PNG/PDF/SVG export → v0.3 | |

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Please report security issues privately as described in
[SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE)
