# Decisions (ADR log) — Boardy

> Architecture Decision Records. Append a new entry whenever a non-obvious choice is made
> (or reversed). Newest first. Never rewrite history — supersede with a new entry.

## ADR-006: Ship the rewrite in milestones M0–M4
- **Date:** 2026-11-30
- **Status:** accepted
- **Context:** The owner chose all four v1 feature groups: core canvas, workspaces and sharing,
  connectors/frames/images, and comments/templates/export. That is too much for one release.
- **Decision:** Ship in five milestones:
  - M0: foundation
  - M1: auth + workspaces
  - M2: realtime canvas (released as v0.1)
  - M3: rich content
  - M4: collaboration extras

  Each milestone must be runnable and releasable on its own. See `docs/ARCHITECTURE.md`.
- **Alternatives:** One big v1 was rejected: nothing usable for months, and hard for
  contributors to join partway through.
- **Consequences:** Some M1 data-model work (board roles, share links) is designed up front but
  built later.

## ADR-005: Monorepo with `frontend/` + `backend/` + docker compose
- **Date:** 2026-11-30
- **Status:** accepted (compose as the primary deploy path is still pending: Q6)
- **Context:** The owner wants both surfaces in one folder, and the project is open source.
- **Decision:**
  - The existing Next.js app moves to `frontend/` via `git mv`, so its history is kept.
  - FastAPI goes in `backend/`.
  - `docker-compose.yml` at the root runs everything.
- **Alternatives:** Separate repos were rejected: more friction for contributors, and API
  changes spread across PRs in two places.

## ADR-004: Keep and port the Next.js frontend
- **Date:** 2026-11-30
- **Status:** accepted
- **Decision:**
  - Upgrade to the canonical stack (Next 16, React 19, Tailwind v4, pnpm, TanStack Query).
  - Replace Convex/Clerk/Liveblocks calls with `apiFetch` → server actions plus a Yjs
    provider.
  - Replace Zustand with Context.
- **Alternatives:** A fresh rewrite was rejected because it throws away working UI.

## ADR-003: Our own auth and workspaces in FastAPI (replacing Clerk)
- **Date:** 2026-11-30
- **Status:** accepted (authz shape is pending: Q3)
- **Decision:** Email+password plus optional GitHub/Google OAuth. Canonical JWT / bcrypt /
  denylist. Our own `workspaces`, `workspace_members` and invites tables.
- **Alternatives:**
  - Keep Clerk: rejected because it is paid and closed, a dependency for every self-hoster.
  - Keycloak/Authentik: rejected as too heavy to run.
- **Consequences:** We own the security of password reset, verification and OAuth linking.

## ADR-002: Yjs CRDT over a FastAPI WebSocket, saved to Postgres (replacing Liveblocks)
- **Date:** 2026-11-30
- **Status:** accepted
- **Decision:**
  - One Yjs document per board, served by pycrdt-websocket (to be confirmed by the M2 spike)
    inside the backend.
  - Updates are appended to `board_document_updates` and compacted into
    `board_documents.snapshot`.
  - Access uses a 60 s single-use ticket.
  - Edits from viewers and commenters are dropped on the server.
- **Alternatives:**
  - Our own JSON-ops protocol: rejected because we'd have to build conflicts, reconnects and
    undo ourselves.
  - Keeping Liveblocks: rejected because it is closed and board data lives outside our DB.
- **Consequences:**
  - Rooms live in process memory, so v1 runs one backend process.
  - The Python CRDT library is younger than the JS one.

## ADR-001: Adopt canonical backend + frontend conventions
- **Date:** 2026-11-30
- **Status:** accepted, with the deviations proposed in `docs/ARCHITECTURE.md` §16 (Q3–Q9)
  pending owner approval
- **Decision:** Follow `backend/_shared` and `frontend-web/_shared`. Any deviation needs its own
  ADR.
