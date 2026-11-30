# API — Boardy

> Endpoint inventory, contracts, and auth requirements. Must match the code exactly.
> Update in the same task as any route change.

**Current backend: Convex functions + one Next.js route handler (prototype).** The target
FastAPI surface is in `docs/ARCHITECTURE.md` §6. It is not built yet, and this file will be
rewritten as each router lands (M1+).

## Convex functions
| Function | Kind | Auth | Purpose |
|----------|------|------|---------|
| `board.create` | mutation | Clerk identity | create board in org |
| `board.remove` | mutation | Clerk identity | delete board (+ its favourites) |
| `board.update` | mutation | Clerk identity | rename |
| `board.favorite` / `board.unfavorite` | mutation | Clerk identity | toggle favourite |
| `board.get` | query | — | single board by id |
| `boards.get` | query | Clerk identity | list org boards (search / favourites filter) |

## Next.js route handlers
| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| POST | `/api/liveblocks-auth` | Clerk session; board.orgId must match | issue Liveblocks room session. **Contains a hard-coded secret key: rotate it** |

_Last updated: 2026-11-30_
