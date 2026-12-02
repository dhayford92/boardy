# Architecture — Boardy

> System design as it currently IS. The target design for the rewrite is in
> `docs/ARCHITECTURE.md`. This file is rewritten section by section as milestones land.

## Repo layout
- `backend/`: FastAPI + Tortoise ORM + Aerich (canonical structure; ADR-008 deviations).
- `frontend/`: Next.js 16 app (M1b).
- `docker-compose.yml`: postgres, redis, mailpit, backend, frontend (`API_URL=http://backend:8000`).
  SeaweedFS joins in M3 (ADR-010). Host ports for Postgres and Redis
  are set by `POSTGRES_PORT` / `REDIS_PORT` (root `.env`).
- `.github/workflows/ci.yml`: backend lint/migrate/test, Docker build, gitleaks.

# Backend (M2a)

## Stack
FastAPI · Tortoise ORM + Aerich · PostgreSQL 16 · Redis 7 · APScheduler · SlowAPI ·
python-jose · bcrypt · Resend (pluggable backend planned for M1) · boto3 (S3-compatible;
reworked in M3) · Sentry (optional).

## Components
- `/users`: `client_auth_router` (auth + OAuth) and `profile_router`, via `AuthController` and
  `ProfileController`.
- `/core`: `client_workspaces_router` (+ `invite_router`) → `WorkspaceController`;
  `client_boards_router` → `BoardController`; `client_board_realtime_router` (ticket + WS) →
  `RealtimeController`.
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

## Realtime (`src/services/realtime/`, ADR-007/013)
- `yprotocol.py`: message framing; awareness parse/encode (UTF-8 byte lengths).
- `ticket_service.py`: `ws_ticket` JWT (60 s) + single-use Redis claim `ws_ticket:used:{jti}`.
- `room_manager.py` (`room_manager` singleton, started/stopped in the lifespan): one pycrdt `Doc`
  per open board; broadcasts updates/awareness; flushes the queue to `board_document_updates`
  every `REALTIME_FLUSH_INTERVAL_SECONDS` (1 s); after the last socket leaves +
  `REALTIME_ROOM_GRACE_SECONDS` (30 s) it flushes, compacts into `board_documents` and drops the
  room. Shutdown flushes and compacts every room.
- Access changes call `close_board` (delete → 4404) or `revalidate_board/user/workspace`
  (visibility, member role/removal/leave, workspace delete, account delete → 4403).
- `document_store.py`: load (snapshot ⊕ log), append, compact (deletes only folded ids), copy
  (duplicate board; the live room is flushed first).
- **Single process:** rooms live in memory; one uvicorn worker (docs section 13).

## Config safety
`configs/settings.py` refuses to start when `DEBUG=false` and `API_SECRET_KEY` is the default
or shorter than 32 characters.

## Background jobs (APScheduler)
| Job | Trigger | Does |
|-----|---------|------|
| `compact_idle_documents` | every 5 min | fold leftover update rows (crash/forced stop) into snapshots for boards without a live room, ≤100 boards/run |
| `purge_deleted_boards` | daily 03:00 | hard-delete boards/workspaces soft-deleted > `BOARD_PURGE_AFTER_DAYS` (30); cascades documents |

## Authorization model
- `client` persona guard plus `CurrentVerifiedUser` (email verification when required).
- Workspace roles owner > admin > member. Effective board role = editor if workspace
  owner/admin, the creator, or a member and `visibility=workspace`; otherwise no access (404).
  Delete and visibility changes need the creator or a workspace owner/admin. (ADR-008, ADR-011)

## Email
`MAIL_BACKEND`: `console` (dev only, refused when DEBUG=false), `smtp` (compose → Mailpit),
`resend`. Sent via BackgroundTasks; failures are logged and swallowed. Templates are in
`src/templates/`.

# Frontend (M1b)

## Stack
Next.js 16.4 (App Router, Turbopack, Cache Components + Partial Prefetching, standalone output) ·
React 19.3 · TypeScript strict · Tailwind v4 · shadcn/ui new-york/stone (radix-ui) ·
TanStack Query 5 · react-hook-form + zod 4 · sonner · next-themes · date-fns · pnpm.

## Route map
| Route | Group | Protected | Purpose |
|-------|-------|-----------|---------|
| `/login`, `/register`, `/forgot-password`, `/reset-password`, `/verify-email`, `/oauth/callback/[provider]` | `(auth)` | no (login/register bounce signed-in users to `/`) | auth flows |
| `/` | — | yes | client redirect to the first workspace |
| `/w/[slug]` | `(app)` | yes | board grid (`?search=`, `?favorites=true`) |
| `/w/[slug]/members` | `(app)` | yes | members, roles, transfer, remove, pending invites (admin) |
| `/w/[slug]/settings` | `(app)` | yes | rename (admin), leave, delete (owner, not personal) |
| `/board/[boardId]` | `(app)` | yes | realtime canvas (M2b) |
| `/settings/profile` | `(app)` | yes | name, password (set/change), delete account |
| `/invite/[token]` | `(app)` | yes (signed-out → `/login?next=`) | preview + accept |

Protection: `proxy.ts` only (ADR-012). `next` redirects are restricted to same-site paths
(`safeNextPath`).

## Component tiers
- `components/ui/`: shadcn primitives + `states`, `error-boundary`, `confirm-dialog`, `hint`.
- `components/page/`: `workspace-shell` (rail | sidebar | header + content), `workspace-rail`,
  `workspace-sidebar`, `app-header` (URL-driven search, invite), `user-menu`,
  `verify-email-banner`.
- `components/custom/`: `auth/*` forms, `boards/*` (`board-grid`, `board-card`,
  `board-actions`, `new-board-tile`), `workspaces/*` (`create-workspace-dialog`,
  `invite-dialog`, `members-panel`, `workspace-settings`), `profile/profile-settings`,
  `common/input-field` (generic).

## Realtime canvas (M2b, ADR-013/014)
- `hooks/use-board-connection.ts`: Y.Doc, y-websocket provider (fresh ticket per connect,
  backoff, permanent close codes, `disableBc`), `BoardStore`, per-user `Y.UndoManager`.
- `lib/board/store.ts` (snapshot store, `LOCAL_ORIGIN`), `mutations.ts` (all doc writes, one
  transaction each), `geometry.ts` (resize, hit testing, stroke paths, colours), `arrange.ts`
  (clipboard, groups, align, rotation), `camera.ts` (zoom, fit, centre), `snap.ts` (smart
  guides + grid, ADR-025) and `text.ts` (Y.Text diff edits, caret
  helpers, ADR-028), `connector.ts` (connector routes, caps, label position, bounds
  and hit tests, ADR-026; used by the canvas and the export renderer).
- `hooks/use-board-store.ts`: `useLayerIds`, `useLayer`, `useLayers`, `usePeers`, `useUndoState`.
- `app/(app)/board/[boardId]/_components/`: `canvas.tsx` (pointer state machine, camera,
  shortcuts, presence, dot grid, guides), `layers/layer-preview.tsx`, `selection-box.tsx`,
  `properties-panel.tsx`, `navigation.tsx` (zoom bar + minimap), `find-bar.tsx`,
  `shortcut-sheet.tsx`, `presence.tsx` (cursors,
  participants), `toolbar.tsx`, `info.tsx`. View preferences (grid, snap, minimap, panel
  collapsed) use `hooks/use-stored-flag.ts` (localStorage). `Canvas` is keyed by
  board id (one doc per mount).

## State boundaries
| State | Where |
|-------|-------|
| profile, workspaces, members, invites, boards | TanStack Query (`queryKeys`) |
| current workspace | derived: `useCurrentWorkspace()` = workspaces query + `[slug]` param |
| rename-board dialog | React Context (`providers/rename-board-provider`) |
| search / favourites filter | URL search params |
| board content (layers, order) | **shared realtime doc** (Yjs) via `BoardStore` + `useSyncExternalStore` |
| cursors, selections, identity | Yjs awareness (ephemeral; identity stamped by the server) |
| canvas mode, camera, selection, editing id | local state in `Canvas` |

## Data-fetch flow
`hooks/apiFetch` (Bearer from httpOnly cookie via `getAccessToken`, normalized `ApiError`) →
`lib/actions/*` (`"use server"`, `run()` → `ActionResult`) → `useQuery(unwrap(...))` /
`useMutation` with `result.error` checks → toast + invalidate.

_Last updated: 2026-11-30_
