# Architecture — Boardy

> System design as it currently IS. The target design for the rewrite is in
> `docs/ARCHITECTURE.md`. This file is rewritten section by section as milestones land.

## Current stack (prototype on `main`)
- Next.js 14 App Router (npm), Tailwind v3, shadcn/ui, Zustand (rename modal).
- **Convex** for data (`convex/`), **Clerk** for auth + organisations (`middleware.ts`),
  **Liveblocks** for presence (`liveblocks.config.ts`, `app/api/liveblocks-auth/route.ts`).
- There is no backend of our own and no background jobs.

## Route / page map (current)
| Route | Purpose |
|-------|---------|
| `/` (`app/(dashboard)`) | org sidebar, board grid, search, favourites |
| `/board/[boardId]` | canvas shell: info, participants, toolbar, cursors |
| `/api/liveblocks-auth` | Liveblocks session endpoint |

## Canvas (current)
- Types in `types/canvas.ts` (LayerType, CanvasMode, Camera, Color).
- Liveblocks presence carries only `cursor`. The Storage type is empty, so **no layers are
  saved yet**.

## Target
See `docs/ARCHITECTURE.md`. Status: designing. Milestones are in ADR-006.

_Last updated: 2026-11-30_
