# API — Boardy

> Endpoint inventory, contracts, and auth requirements. Must match the routers exactly.
> Update in the same task as any route change.

## Conventions
- URL: `/{domain}/api/v1/{persona}/{feature}`. The persona is always `client`.
- Success `{message, data?}`; list `{data, current_page, page_limit, total_count}`; errors via
  `HTTPException` → `{detail}` + `X-Error-Code` header; snake_case, ISO-8601 UTC.

## Backend (FastAPI)
| Method | Path | Auth | Rate limit | Purpose | Consumed by (web) |
|--------|------|------|------------|---------|-------------------|
| GET | `/health` | public | default | `{status, version, checks:{database, redis}}`; 200 or 503 | compose healthcheck, CI |
| GET | `/utils/api/v1/platform/ping` | public | default | liveness of utils sub-app | — |

The target surface is in `docs/ARCHITECTURE.md` section 6.

## Legacy (frontend, removed in M1/M2)
| Function / route | Kind | Purpose |
|------------------|------|---------|
| `board.create/remove/update/favorite/unfavorite` | Convex mutation | board CRUD + favourites |
| `board.get`, `boards.get` | Convex query | single board / org list with search + favourites |
| `POST /api/liveblocks-auth` | Next route | Liveblocks session (secret from env) |

_Last updated: 2026-11-30_
