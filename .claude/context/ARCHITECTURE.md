# Architecture — Boardy

> System design as it currently IS. The target design for the rewrite is in
> `docs/ARCHITECTURE.md`. This file is rewritten section by section as milestones land.

## Repo layout
- `backend/`: FastAPI + Tortoise ORM + Aerich (canonical structure; ADR-008 deviations).
- `frontend/`: the legacy Next.js prototype (still Convex/Clerk/Liveblocks).
- `docker-compose.yml`: postgres, redis, mailpit, backend. The frontend joins in M1; an
  S3-compatible store joins in M3 (MinIO images are no longer on Docker Hub). Host ports for Postgres and Redis
  are set by `POSTGRES_PORT` / `REDIS_PORT` (root `.env`).
- `.github/workflows/ci.yml`: backend lint/migrate/test, Docker build, gitleaks.

# Backend (M1a)

## Stack
FastAPI · Tortoise ORM + Aerich · PostgreSQL 16 · Redis 7 · APScheduler · SlowAPI ·
python-jose · bcrypt · Resend (pluggable backend planned for M1) · boto3 (S3-compatible;
reworked in M3) · Sentry (optional).

## Components
- `/users`: `client_auth_router` (auth + OAuth) and `profile_router`, via `AuthController` and
  `ProfileController`.
- `/core`: `client_workspaces_router` (+ `invite_router`) → `WorkspaceController`;
  `client_boards_router` → `BoardController`.
- `/utils`: `platform_router` (`/platform/ping`), `client_config_router` (public config).
- Services: `access` (WorkspaceAccessService / BoardAccessService; all role checks),
  `oauth` (GitHub/Google code flow, Redis state), `workspace` (create with owner, personal
  workspace), `email` (console/smtp/resend + Jinja2), `auth` (JWT incl. purpose tokens,
  bcrypt async, denylist + session cutoff), `activity`. `storage` is untouched until M3.
- `main.py`: `/health` (database + redis checks via `configs.lifespan.get_redis_client()`;
  503 when degraded). Middleware: RequestID,
  GZip, CORS (`FRONTEND_BASE_URL`, plus localhost in DEBUG), SlowAPI.
- `src/libs/base_model.py`: `TimestampedModel` abstract base.
- `src/libs/auth.py`: `CurrentUser`, `CurrentClientUser` (single persona).

## Config safety
`configs/settings.py` refuses to start when `DEBUG=false` and `API_SECRET_KEY` is the default
or shorter than 32 characters.

## Background jobs
None registered yet.

## Authorization model
- `client` persona guard plus `CurrentVerifiedUser` (email verification when required).
- Workspace roles owner > admin > member. Effective board role = editor if workspace
  owner/admin, the creator, or a member and `visibility=workspace`; otherwise no access (404).
  Delete and visibility changes need the creator or a workspace owner/admin. (ADR-008, ADR-011)

## Email
`MAIL_BACKEND`: `console` (dev only, refused when DEBUG=false), `smtp` (compose → Mailpit),
`resend`. Sent via BackgroundTasks; failures are logged and swallowed. Templates are in
`src/templates/`.

# Frontend (legacy, unchanged except env)

| Route | Purpose |
|-------|---------|
| `/` (`app/(dashboard)`) | org sidebar, board grid, search, favourites |
| `/board/[boardId]` | canvas shell: info, participants, toolbar, cursors |
| `/api/liveblocks-auth` | Liveblocks session endpoint (secret from `LIVEBLOCKS_SECRET_KEY`) |

Canvas types are in `frontend/types/canvas.ts`. Liveblocks presence carries only `cursor`, and
no layers are saved.

_Last updated: 2026-11-30_
