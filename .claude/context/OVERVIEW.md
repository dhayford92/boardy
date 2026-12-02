# Overview — Boardy

> Product purpose, users, and core flows. Keep factual and current. Update this file in the
> same task whenever the product's purpose, personas, or primary flows change.

## What this is
Boardy is an open-source, self-hostable, real-time collaborative whiteboard in the same genre
as Miro, with its own name and look. Teams organise boards in workspaces and co-edit an
infinite canvas with live cursors. The most important property is real-time co-editing that
never loses work.

**Current state (2026-12-01):** M3 built (v0.2 scope): connectors, frames, images, board
sharing (members + links), preview thumbnails, uploaded avatars (all tested and browser-verified).
**M4 built (v0.3 scope):** export (PNG/SVG/PDF), comments, templates.
**In progress:** v1 roadmap M5–M11 (ADR-022). M5a (shape library + properties panel), M5b (editing tools) and M5c (grid, snapping, guides, navigation, connector styles + labels) done; M5d in three parts (ADR-027): M5d1 (find, shortcut sheet, follow mode) and M5d2 (`Y.Text` for notes, text and shape labels) done; M5d3 (version history + restore, editors only) next. M2 (realtime
canvas) and M1 (below) done. Self-hosted with `docker compose up`:
accounts (email + optional GitHub/Google), workspaces with members/invites/roles, boards
(create, rename, duplicate, delete, search, favourites, private/workspace visibility). Boards
are live: shapes, notes, text, pen, undo/redo, cursors, saved to Postgres. Design:
`docs/ARCHITECTURE.md`.

## Users & roles
| Persona | Description | `user_type` |
|---------|-------------|-------------|
| User | Anyone with an account. Workspace and board roles decide what they can do | `client` |


## Core flows
1. Sign up / sign in: email+password, or GitHub/Google when configured.
2. Create a workspace, or join one by accepting an emailed invite.
3. Board lifecycle: create, rename, favourite, search, delete.
4. Real-time co-editing of the canvas, with presence.
5. Sharing a board with roles or links; guests see it under "Shared with me".
6. Comment on a board: threads pinned to a point or shape, live for everyone; resolve / reopen.
7. Export a board or selection as PNG, SVG or PDF.
8. Start a board from a built-in or workspace template; save any board as a template.

## Out of scope (for now)
- Anonymous board access, mobile apps, offline-first editing, SSO, an instance-admin console.
- Billing: not planned (open-source, self-hosted).
- More than one realtime backend process.

_Last updated: 2026-12-01 (M4)_
