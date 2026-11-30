# Overview — Boardy

> Product purpose, users, and core flows. Keep factual and current. Update this file in the
> same task whenever the product's purpose, personas, or primary flows change.

## What this is
Boardy is an open-source, self-hostable, real-time collaborative whiteboard in the same genre
as Miro, with its own name and look. Teams organise boards in workspaces and co-edit an
infinite canvas with live cursors. The most important property is real-time co-editing that
never loses work.

**Current state (2026-11-30):** a monorepo being rewritten (milestone M0 done).
- `frontend/` is still the prototype: Next.js 14 + Convex + Clerk + Liveblocks, with a board
  dashboard and a canvas shell with live cursors. No canvas layers are saved yet.
- `backend/` is a FastAPI skeleton with `/health` only.

The target design is in `docs/ARCHITECTURE.md`.

## Users & roles
| Persona | Description | `user_type` |
|---------|-------------|-------------|
| User | Anyone with an account. Workspace and board roles decide what they can do | `client` (target) |

Current prototype: Clerk users and Clerk organisations, with no roles inside the app.

## Core flows
1. Sign up / sign in. Currently Clerk; target is our own email+password + GitHub/Google OAuth.
2. Create or join a workspace. Currently a Clerk organisation; target is our own workspaces and
   invites.
3. Board lifecycle: create, rename, favourite, search, delete.
4. Real-time co-editing of the canvas, with presence.
5. Sharing a board with roles or links (target).
6. Comments, templates, export (target).

## Out of scope (for now)
- Anonymous board access, mobile apps, offline-first editing, billing, SSO, an instance-admin
  console.
- More than one realtime backend process.

_Last updated: 2026-11-30_
