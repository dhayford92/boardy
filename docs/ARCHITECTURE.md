# Boardy — Architecture (v1 design)

> Status: **building** (M0 foundation done). This document is the contract the rewrite is
> built against. All design questions in §16 were resolved on 2026-11-30.

---

## 0. Snapshot

- **Working name:** Boardy
- **Owner:** Denzel Hayford
- **Date:** 2026-11-30
- **Status:** designing (rewrite of the Next.js + Convex + Clerk + Liveblocks prototype)

Boardy is an open-source, self-hostable, real-time collaborative whiteboard for teams: you
draw shapes, sticky notes, connectors, frames and images on an infinite canvas, with other
people's cursors moving live, and you organise boards into workspaces. The one thing it has to
do well is **real-time co-editing that never loses work**, meaning concurrent edits merge
correctly and survive disconnects and restarts.

---

## 1. Problem statement

The prototype depends on three closed, paid services (Convex, Clerk, Liveblocks). Nobody can
self-host it or contribute without accounts on all three, and the board content lives in
Liveblocks instead of a database we control. The rewrite moves everything to an open stack:
FastAPI + PostgreSQL + Redis + Yjs. The result is a whiteboard anyone can run with
`docker compose up`.

**Success:** a new contributor clones the repo, runs one command, signs up locally, and
co-edits a board in two browser windows.

**In scope for v1 since 2026-12-01 (ADR-022):** voting, timers, AI features, charts, app
connectors, an MCP server and agent access. See Milestones M5–M11.

**Out of scope for v1** (goes on the public roadmap):
- Anonymous (logged-out) board access. Share links still require an account (see §16).
- Native mobile apps, and offline-first editing (IndexedDB cache).
- SSO/SAML, an instance-admin console.
- Video/audio, mind-map mode.
- Running more than one realtime process at once (see §13).

**Not planned:** billing or paid plans. Boardy is MIT-licensed, self-hosted software.

---

## 2. Users & roles

| Persona | Description | `user_type` | Key permissions |
|---------|-------------|-------------|-----------------|
| User | Anyone with an account | `client` | Everything below is decided by membership roles, not by persona |

There is **one persona**. What a user can do depends on their **role in a workspace** and
their **role on a board**:

| Scope | Role | Can |
|-------|------|-----|
| Workspace | `owner` | everything, delete workspace, transfer ownership |
| Workspace | `admin` | manage members/invites, all boards in workspace |
| Workspace | `member` | create boards; edit boards with `visibility=workspace` |
| Board | `editor` | edit canvas, comment, rename |
| Board | `commenter` | view + comment |
| Board | `viewer` | view only (cursor presence still visible) |

**Effective board role** is the highest of:
1. the user's explicit `board_members` row;
2. `editor` if they are a workspace member and `board.visibility = workspace`;
3. `editor` if they are a workspace `owner`/`admin`, or the board's creator.

Otherwise the user has no access, and the API returns 404 (not 403) so it doesn't confirm the
board exists.

**Authorization model (ADR-008):** this is a **hybrid**. It uses the `client` persona guard
from the conventions, plus **fixed-enum** membership roles checked in a shared
`BoardAccessService`. It is not one of the three canonical models:
- Persona-only is too coarse.
- JSON RBAC (configurable roles) is more than a whiteboard needs.
- Team + Postgres RLS means one token per tenant, but a user here switches between workspaces
  and gets per-board guest access, so a team-scoped JWT doesn't fit.

---

## 3. Core flows

1. **Sign up / sign in.** Email+password or GitHub/Google OAuth → tokens → httpOnly cookies.
   Failure modes: duplicate email (409), unverified email (403 if verification is required),
   OAuth state mismatch (400).
2. **Workspace onboarding.** The first login auto-creates a personal workspace. Owners invite
   people by email → the invitee opens the link → signs in → accepts → becomes a member.
   Failure modes: expired or revoked invite (410), email mismatch (403).
3. **Board lifecycle.** Create (blank or from a template) → rename / favourite / duplicate /
   change visibility → soft delete → hard purge after 30 days.
4. **Real-time editing (critical path).**
   1. Open board → `POST realtime-ticket` (REST, cookie auth) → short-lived ticket.
   2. Open the WebSocket with the ticket → Yjs sync step 1/2 → live updates and presence.
   3. The server saves updates to Postgres and compacts them periodically.

   Failure modes: ticket expired or reused (WS close 4401), role revoked mid-session (close
   4403), server restart (the client reconnects and resyncs; nothing lost once saved).
5. **Sharing.** Invite a user to a board with a role, or create a share link (role +
   optional expiry). Whoever opens it signs in and gets a `board_members` row.
6. **Images.** Ask for a presigned upload URL → upload straight to the S3 store → mark complete →
   the image shape in the Yjs doc references `asset_id`. Images are read through an
   auth-checked redirect to a presigned GET.
7. **Comments.** Create a thread anchored to a point or a shape → reply → resolve. Comments
   live in Postgres (queryable, notifiable later). A lightweight WS event tells other clients
   to refetch.

---

## 4. System components

```
                 ┌──────────────────────── docker compose ────────────────────────┐
 browser ──HTTP──▶ frontend (Next.js 16)  ──server actions (Bearer)──▶ backend     │
    │             │                                                   (FastAPI)    │
    └────────────── WebSocket (Yjs, ticket) ──────────────────────────▶   │        │
                 │                                       ┌───────────────┼──────┐ │
                 │                                       ▼               ▼      ▼ │
                 │                                  PostgreSQL        Redis   S3   │
                 │                                                    (S3)  Mailpit│
                 └─────────────────────────────────────────────────────────────────┘
```

- **In-process (backend):** sub-apps `/users`, `/core`, `/utils`; the realtime room manager
(a FastAPI `WebSocket` endpoint + `pycrdt`, ADR-007) inside `/core`; APScheduler jobs; SlowAPI limiter.
- **External services** (all of them self-hostable, all in compose):
  - PostgreSQL 16 (+ `pg_trgm`)
  - Redis 7 (token denylist, rate limits, single-use tickets)
  - S3-compatible storage (DO Spaces / S3 / R2 in prod; SeaweedFS in dev (ADR-010))
  - Email: SMTP (Mailpit in dev) or Resend, selected by `MAIL_BACKEND` (ADR-008)
  - OAuth: GitHub and Google (optional; disabled when no client ID is set)

Backend tree: the canonical `structure.md` layout. Realtime code lives in
`src/services/realtime/` (`room_manager.py`, `yprotocol.py` (y-protocols sync/awareness framing), `document_store.py`, `ticket_service.py`) and is
exposed by `src/apps/core/routers/client_board_realtime_router.py`.

---

## 5. Data flow

**REST (for example, rename a board):** browser → Next server action → `apiFetch` (Bearer
taken from the httpOnly cookie) → `PATCH /core/api/v1/client/boards/{id}` → `CurrentClientUser`
guard → `BoardController.update` → `BoardAccessService.require(board_id, user, min_role=editor)`
→ `BoardModel.save()` → `ActivityService.log("board.renamed")`. Both writes happen in one
`in_transaction()`. The client then invalidates `queryKeys.boards.detail(id)` and `list()`.

The title is the one field held in Postgres **and** shown on the canvas. Postgres is the source
of truth for it. The canvas header reads it via TanStack Query, and it is not stored in the Yjs
doc.

**Realtime:**
1. The client calls `POST /core/api/v1/client/boards/{id}/realtime-ticket`. The server checks
   access, then mints a JWT with `type="ws_ticket"`, `board_id`, `role`, a 60 s expiry and a
   `jti`.
2. The client connects to `wss://…/core/api/v1/client/boards/{id}/ws?ticket=…`.
3. On connect the server:
   - verifies the ticket;
   - checks `board_id` matches the URL;
   - claims the `jti` once (Redis `SETNX`) so a ticket can't be replayed;
   - checks the `Origin` header against `FRONTEND_BASE_URL`;
   - joins the room.
4. **Room load:** if the room isn't in memory, it is rebuilt from the
   `board_documents.snapshot` row plus any `board_document_updates` rows.
5. **Incoming messages:**
   - sync / update messages from an `editor` are applied, broadcast, and queued for
     persistence;
   - document updates from a `viewer` or `commenter` are **dropped** (their awareness messages
     are still allowed);
   - anything over `REALTIME_MAX_MESSAGE_BYTES` (1 MB) closes the socket.
6. **Persistence:** queued updates are flushed every ~1 s (or every 50 updates) as rows in
   `board_document_updates`. Yjs updates merge commutatively, so row order doesn't affect
   correctness.
7. **Compaction:** done by a job (§10) and when the last client leaves the room. The room's
   state is encoded into `snapshot`, and the merged update rows are deleted in the same
   transaction.

**Yjs document shape:**
- `layers: Y.Map<layer_id, Y.Map>`, holding `type`, `x`, `y`, `width`, `height`, `rotation`,
  `fill`, `stroke`, `text` (`Y.Text` for text/notes), `points` (pen), `frame_id?`, `asset_id?`.
  Connectors carry `from_id`/`to_id` (centre-to-edge; per-side anchors are not built yet) plus
  optional `route`, `stroke_width`, `stroke_dash`, `start_cap`, `end_cap` and `label`
  (ADR-026). The full field list lives in `frontend/types/canvas.ts`.
- `layer_order: Y.Array<layer_id>`, which sets z-order.
- `meta: Y.Map`, for board-level settings such as the background. (Grid, snap and minimap
  are per-user view preferences instead, ADR-025.)

Undo/redo uses `Y.UndoManager` scoped to local changes, so each user undoes only their own
edits.

---

## 6. API surface

Persona prefix `client` throughout. Auth = `CurrentClientUser` unless marked public. "Access"
is the minimum effective board role (§2) or workspace role.

### `/users`
| Method | Path | Auth | Rate limit | Purpose |
|--------|------|------|------------|---------|
| POST | `/users/api/v1/client/auth/register` | public | REGISTER | create account (+ personal workspace) |
| POST | `/users/api/v1/client/auth/login` | public | LOGIN | email+password → tokens |
| POST | `/users/api/v1/client/auth/refresh` | public (refresh JWT) | REFRESH_TOKEN | new access token |
| POST | `/users/api/v1/client/auth/logout` | client | — | denylist current jti |
| POST | `/users/api/v1/client/auth/verify-email` | public (typed token) | OTP_VERIFICATION | confirm email |
| POST | `/users/api/v1/client/auth/resend-verification` | client | OTP_VERIFICATION | resend email |
| POST | `/users/api/v1/client/auth/forgot-password` | public | OTP_VERIFICATION | email a reset link (always 200) |
| POST | `/users/api/v1/client/auth/reset-password` | public (typed token) | OTP_VERIFICATION | set password, revoke all sessions |
| GET | `/users/api/v1/client/auth/oauth/{provider}/authorize-url` | public | LOGIN | provider URL + state |
| POST | `/users/api/v1/client/auth/oauth/{provider}/callback` | public | LOGIN | code+state → tokens (link or create) |
| GET | `/users/api/v1/client/profile` | client | — | current user |
| PATCH | `/users/api/v1/client/profile` | client | — | name |
| POST / DELETE | `/users/api/v1/client/profile/avatar` (+ `POST …/avatar/complete`) | client | `AVATAR_UPLOAD` | upload (presigned PUT of a browser-made 256×256 PNG) / remove the avatar (ADR-016) |
| PATCH | `/users/api/v1/client/profile/password` | client | LOGIN | change password |
| DELETE | `/users/api/v1/client/profile` | client | — | soft-delete account |

### `/core`: workspaces
| Method | Path | Access | Purpose |
|--------|------|--------|---------|
| GET | `/core/api/v1/client/workspaces` | member | my workspaces (+ my role) |
| POST | `/core/api/v1/client/workspaces` | client | create |
| GET / PATCH / DELETE | `/core/api/v1/client/workspaces/{workspace_id}` | member / admin / owner | read / update / soft delete |
| GET | `/core/api/v1/client/workspaces/{workspace_id}/members` | member | list |
| PATCH / DELETE | `/core/api/v1/client/workspaces/{workspace_id}/members/{user_id}` | admin | change role / remove |
| POST | `/core/api/v1/client/workspaces/{workspace_id}/leave` | member | leave (owner must transfer first) |
| GET / POST | `/core/api/v1/client/workspaces/{workspace_id}/invites` | admin | list / create (emails) |
| DELETE | `/core/api/v1/client/workspaces/{workspace_id}/invites/{invite_id}` | admin | revoke |
| GET | `/core/api/v1/client/invites/{token}` | client | preview (workspace name, inviter) |
| POST | `/core/api/v1/client/invites/{token}/accept` | client | join |

### `/core`: boards
| Method | Path | Access | Purpose |
|--------|------|--------|---------|
| GET | `/core/api/v1/client/boards?workspace_id&search&favorites&page&limit` | member | paginated list, includes `is_favorite`, `role`, `author` |
| POST | `/core/api/v1/client/boards` | member | create `{workspace_id, title, template_id?}` |
| GET / PATCH / DELETE | `/core/api/v1/client/boards/{board_id}` | viewer / editor / editor+creator-or-admin | read / title+visibility / soft delete |
| POST | `/core/api/v1/client/boards/{board_id}/duplicate` | viewer + workspace member | copy snapshot |
| POST / DELETE | `/core/api/v1/client/boards/{board_id}/favorite` | viewer | toggle favourite |
| GET | `/core/api/v1/client/boards/{board_id}/members` | viewer | list explicit members |
| PUT / DELETE | `/core/api/v1/client/boards/{board_id}/members/{user_id}` | editor | grant / revoke role (closes their sockets) |
| GET / POST | `/core/api/v1/client/boards/{board_id}/share-links` | editor | list / create `{role, expires_at?}` |
| DELETE | `/core/api/v1/client/boards/{board_id}/share-links/{link_id}` | editor | revoke |
| POST | `/core/api/v1/client/share-links/{token}/join` | client | become a board member |
| POST | `/core/api/v1/client/boards/{board_id}/realtime-ticket` | viewer (rate limit `REALTIME_TICKET`) | `{ticket, expires_in, role}` |
| WS | `/core/api/v1/client/boards/{board_id}/ws?ticket=` | ticket | Yjs sync + awareness + `comments.changed` events |
| POST | `/core/api/v1/client/boards/{board_id}/thumbnail` | editor (rate limit `THUMBNAIL_UPLOAD`) | presigned PUT for the board preview PNG (fresh key per upload) |
| POST | `/core/api/v1/client/boards/{board_id}/thumbnail/complete` | editor | verify the PNG, make it the preview, delete the previous one (ADR-015) |
| POST | `/core/api/v1/client/boards/{board_id}/save-as-template` | editor + workspace member | copy into a workspace template (`board_templates`; images left out, ADR-019) |
| DELETE | `/core/api/v1/client/templates/{template_id}` | creator / workspace admin | delete a workspace template |
| GET | `/core/api/v1/client/templates?workspace_id` | member | system + workspace templates |

### `/core`: assets & comments
| Method | Path | Access | Purpose |
|--------|------|--------|---------|
| POST | `/core/api/v1/client/boards/{board_id}/assets` | editor (rate limit `CREATE_RESOURCE`) | `{content_type, size_bytes}` → `{asset_id, upload_url}` |
| POST | `/core/api/v1/client/assets/{asset_id}/complete` | uploader | HEAD-verifies the object, stores dimensions |
| GET | `/core/api/v1/client/assets/{asset_id}` | viewer of owning board | 302 → presigned GET (5 min) |
| GET / POST | `/core/api/v1/client/boards/{board_id}/threads` | viewer / commenter | list (filter resolved) / create with first comment |
| PATCH | `/core/api/v1/client/threads/{thread_id}` | commenter | resolve / reopen / move anchor |
| POST | `/core/api/v1/client/threads/{thread_id}/comments` | commenter | reply |
| PATCH / DELETE | `/core/api/v1/client/comments/{comment_id}` | author (delete: author or editor) | edit / soft delete |

### `/utils`
| Method | Path | Access | Purpose |
|--------|------|--------|---------|
| GET | `/health` (in `main.py`) | public | `{status, version, checks:{database, redis, storage}}` |
| GET | `/utils/api/v1/client/config` | public | public instance flags (`oauth_providers`, `email_verification_required`) |

Contract: snake_case, ISO-8601 UTC, success `{message, data?}`, list
`{data, current_page, page_limit, total_count}`, errors `HTTPException` → `{detail}` +
`X-Error-Code`. Extra rate limits: `REALTIME_TICKET = "60/minute"`.

---

## 7. Database schema

Every table has a UUID PK, `created_at`, `updated_at`, and a nullable `deleted_at`.
They come from the abstract `TimestampedModel` base (`src/libs/base_model.py`, ADR-008).

| Table | Key columns | Relations | Indexes / constraints |
|-------|-------------|-----------|------------------------|
| `users` | email, full_name, avatar_url? (OAuth picture), avatar_key? (uploaded, wins; ADR-016), password_hash? (null for OAuth-only), is_email_verified, status (`active`/`blocked`), last_login_at | — | unique(email) (stored lower-cased) |
| `oauth_accounts` | provider (`github`/`google`), provider_account_id, email | user → `oauth_accounts` | unique(provider, provider_account_id) |
| `workspaces` | name, slug, is_personal | created_by → `created_workspaces` | unique(slug) |
| `workspace_members` | role (`owner`/`admin`/`member`) | workspace → `members`, user → `workspace_memberships` | unique(workspace, user); index(user) |
| `workspace_invites` | email, role, token_hash, expires_at, accepted_at?, revoked_at? | workspace → `invites`, invited_by → `sent_invites` | unique(token_hash); index(workspace, email) |
| `boards` | title, visibility (`workspace`/`private`), thumbnail_key? (templates: see `board_templates`, ADR-019) | workspace → `boards`, created_by → `created_boards` | index(workspace, deleted_at); GIN trigram on title |
| `board_members` | role (`editor`/`commenter`/`viewer`) | board → `members`, user → `board_memberships`, added_by → `added_board_members` | unique(board, user); index(user) |
| `board_share_links` | token_hash, role, expires_at?, revoked_at? | board → `share_links`, created_by → `created_share_links` | unique(token_hash) |
| `board_favorites` | — | user → `favorites`, board → `favorited_by` | unique(user, board) |
| `board_documents` | snapshot (bytea), snapshot_version (int), compacted_at | board → `document` (1:1) | unique(board) |
| `board_document_updates` | update (bytea), size_bytes | board → `document_updates` | index(board, created_at) |
| `assets` | storage_key (uuid-based), content_type, size_bytes, width?, height?, status (`pending`/`ready`) | board → `assets`, uploaded_by → `uploaded_assets` | index(board) |
| `comment_threads` | anchor (JSON: `{x,y}` or `{layer_id,dx,dy}`), resolved_at? | board → `threads`, created_by → `created_threads`, resolved_by → `resolved_threads` | index(board, resolved_at) |
| `comments` | body (text, max 5 000), edited_at? | thread → `comments`, author → `comments` | index(thread, created_at) |
| `activity_logs` | (canonical utils model) action, entity, metadata JSON | actor, workspace? | index(workspace, created_at) |

Notes:
- **Tokens for invites and share links are stored as SHA-256 hashes.** The raw token appears
  only in the URL.
- `board_document_updates` is the only table that grows without limit between compactions. The
  compaction job keeps it bounded (§10, §13).
- The trigram index needs `CREATE EXTENSION pg_trgm` in the first migration. Board search uses
  `title ILIKE %q%`, which that index speeds up.
- Board soft delete also blocks new realtime tickets. The hard purge removes the document,
  updates, assets (and their storage objects) and the thumbnail.

---

## 8. Auth model

These follow the conventions:
- JWT HS256 (python-jose); access token lasts 60 min, refresh token 30 days, stateless, with a
  Redis denylist;
- bcrypt cost 12;
- `HTTPBearer` → `AuthContext` → `CurrentClientUser`.

- **Login methods:**
  - **Email + password.**
  - **GitHub / Google OAuth** (authorization-code flow):
    - The backend creates the `state` and stores it in Redis for 10 min.
    - The frontend route `/oauth/callback/[provider]` posts `code` and `state` to the backend.
    - The backend exchanges the code over `httpx`, then signs in the existing account or
      creates one.
    - If the email already belongs to an account, it is linked only when the provider says the
      email is verified.
  - Each provider is enabled only when its client ID and secret are set.
- **Verification / reset:**
  - Both use typed JWTs: `type="email_verify"` (24 h) and `type="password_reset"` (30 min,
    single use via a denylisted jti). Both are sent by email.
  - A reset revokes all of the user's sessions (`deny_all_for_user`).
  - Verification is enforced only when `REQUIRE_EMAIL_VERIFICATION=true`. It defaults to false
    so a self-hosted instance without email still works.
- **Second token types:** `ws_ticket` (60 s, single use, bound to one board).
- **Authz:** the hybrid described in §2, via `BoardAccessService` / `WorkspaceAccessService`.
  Every controller calls these; routers never check roles inline.
- **Frontend side:** tokens are kept in httpOnly cookies (`boardy_access_token`,
  `boardy_refresh_token`, `sameSite=lax`) with proactive refresh. The browser never sees a JWT,
  only the 60 s WS ticket.

---

## 9. Caching strategy

| Cached data | Store | Key | TTL | Invalidated when |
|-------------|-------|-----|-----|------------------|
| Token denylist | Redis | `token:denied:{jti}` | token life | auto-expire |
| Per-user revoke | Redis | `token:denied:user:{user_id}` | refresh life | un-deny on restore |
| WS ticket single-use | Redis | `ws_ticket:used:{jti}` | 60 s | auto-expire |
| OAuth state | Redis | `oauth:state:{state}` | 10 min | consumed on callback |
| Rate-limit counters | Redis | SlowAPI | window | auto |
| Live board docs | process memory | room per board_id | while ≥1 client connected (+60 s grace) | compacted + evicted on last leave |

Postgres reads are **not cached** in v1. Board lists are cheap indexed queries, so we only add
caching if measurements show we need it.

---

## 10. Background jobs

| Job | Trigger | Cadence | Does | On failure |
|-----|---------|---------|------|------------|
| `compact_board_documents` | interval | 5 min | For boards with > 200 pending updates or updates older than 10 min and no live room: merge into snapshot, delete merged rows (one transaction per board) | log + skip board; retried next run |
| `purge_deleted_boards` | cron | daily 03:00 UTC | hard-delete boards soft-deleted > 30 days, their docs, assets + storage objects | log per board, continue |
| `purge_pending_assets` | cron | daily 03:30 UTC | delete `assets.status=pending` older than 24 h (abandoned uploads) + objects | log, continue |

All three run in **exactly one process** (see §15).

---

## 11. Third-party integrations

| Provider | Purpose | Secrets (env) | Critical path? | Failure handling |
|----------|---------|---------------|----------------|------------------|
| SMTP / Resend | verification, reset, invites | `MAIL_BACKEND`, `SMTP_*` or `MAIL_API_KEY` | no (BackgroundTasks) | log + swallow; invite links are also shown in the UI for copying |
| S3-compatible (SeaweedFS dev; Spaces/S3/R2) | images, thumbnails, avatars | `BUCKET_ENDPOINT`, `BUCKET_KEY`, `BUCKET_SECRET`, `BUCKET_NAME`, `BUCKET_REGION` | yes, for images | 503 + `STORAGE_UNAVAILABLE`; the canvas shows a broken-image placeholder |
| GitHub OAuth | sign-in | `GITHUB_CLIENT_ID/SECRET` | no (optional) | 502 + `OAUTH_PROVIDER_ERROR` |
| Google OAuth | sign-in | `GOOGLE_CLIENT_ID/SECRET` | no (optional) | same |
| Sentry | errors | `SENTRY_DSN` | no | off when unset |

**Storage differs from the conventions (ADR-008):**
- the bucket is **private**, not `public-read`;
- uploads go straight from the browser using **presigned PUT** URLs;
- reads go through an **auth-checked redirect**;
- object keys are `{board_id}/{uuid}.{ext}`, never the uploaded file name (the convention's
  `file.filename` key lets uploads overwrite each other);
- the endpoint is configurable.

Allowed types are png, jpeg, webp and gif, up to 10 MB. **SVG uploads are rejected** because
they can carry scripts.

---

## 12. Error & logging strategy

Follows the conventions (`HTTPException` + `X-Error-Code`, stdlib logger, Sentry, PII redaction,
`X-Request-ID`).

- **Extra `ErrorCodes`:**
  - `WORKSPACE_OWNER_REQUIRED`
  - `INVITE_EXPIRED`, `INVITE_EMAIL_MISMATCH`, `SHARE_LINK_INVALID`
  - `BOARD_ACCESS_DENIED` (used internally; the client sees 404)
  - `STORAGE_UNAVAILABLE`, `ASSET_TOO_LARGE`, `ASSET_TYPE_NOT_ALLOWED`
  - `OAUTH_STATE_INVALID`, `OAUTH_PROVIDER_ERROR`
  - `EMAIL_NOT_VERIFIED`
- **WS close codes:**
  - `4401` bad or expired ticket
  - `4403` access revoked
  - `4404` board gone
  - `4413` message too large
  - `1011` server error

  The client reconnects (with backoff) only on `1006` / `1011` / `1012`.
- **Activity events** (`ActivityService`):
  - `user.registered`
  - `workspace.created`, `workspace.member_added`, `workspace.member_removed`,
    `workspace.role_changed`
  - `board.created`, `board.renamed`, `board.deleted`, `board.visibility_changed`
  - `board.member_granted`, `board.member_revoked`
  - `share_link.created`, `share_link.revoked`
  - `invite.sent`, `invite.accepted`

  Canvas edits are **not** logged here. That volume is far too high, and the Yjs history
  already records them.
- **Redacted:** emails in log lines, all tokens (access, refresh, ticket, invite, share), and
  OAuth codes. The `?ticket=` query string is stripped from access logs.

---

## 13. Scaling considerations

- **First bottleneck: realtime rooms live in one process's memory.** v1 runs **one** backend
  process. That's fine for a self-hosted team instance (hundreds of concurrent editors). To grow
  beyond that, either:
  - (a) route each board to a fixed process (sticky by `board_id`, e.g. a hash at the proxy); or
  - (b) fan updates out between processes with Redis pub/sub.

  Both are roadmap items. The room manager sits behind an interface so either can be added
  later.
- **Unbounded growth:** `board_document_updates` (kept down by compaction) and `activity_logs`
  (add a retention job when needed).
- **Large boards:** the SVG renderer slows down beyond roughly 2–5k layers on mid-range
  hardware. Mitigations, in order: viewport culling → memoised layer components → a
  canvas/WebGL renderer (roadmap).
- **Snapshot size:** each Postgres bytea row has a hard cap. Set a `REALTIME_MAX_DOC_BYTES`
  (20 MB) soft limit and warn the editor.

---

## 14. Security considerations

- **Authorization:** every board-scoped endpoint *and* the WS handshake goes through
  `BoardAccessService`. Viewer/commenter document updates are dropped server-side, not just
  hidden in the UI.
- **Tokens:**
  - WS ticket: 60 s, single use, bound to one board.
  - Invite and share tokens: 32 random bytes, stored hashed, revocable.
  - The reset-password endpoint always returns 200, so it can't be used to discover which
    emails have accounts.
- **WebSocket:**
  - `Origin` must match the allow-list;
  - 1 MB per message;
  - max 50 connections per user;
  - unauthenticated sockets are closed after 5 s.
- **XSS:** text, notes and comments are rendered as text nodes, never as HTML. No SVG uploads.
  The CSP disallows inline scripts.
- **CORS:** only `FRONTEND_BASE_URL`, with credentials. Rate limits on auth, ticket and upload
  endpoints.
- **Secrets:** `.env` is never committed and `.env.example` has placeholders only. CI runs
  gitleaks.
- **Historical leak:** the prototype committed a Liveblocks secret key (commits `36aaec4`, `51c29d6`).
  Since M0 the code reads `LIVEBLOCKS_SECRET_KEY` from the environment. The old key must be
  rotated (owner action); those commits are allowlisted in `.gitleaks.toml`.

---

## 15. Deployment topology

- **Default: `docker compose up`** (ADR-008). The compose file runs these services:
  - `postgres`, `redis`, `mailpit`, and SeaweedFS from M3 (ADR-010);
  - `backend`: `uvicorn main:app`, **one worker**, running `aerich upgrade` on start;
  - `frontend`: `next start` (added in M1, once the frontend no longer needs Clerk/Convex keys).

  Running on bare metal (the convention's default) still works and is documented in the
  README.
- **Environments:**
  - dev: compose with hot reload (code mounted as volumes);
  - prod: compose with built images. There is no staging in the OSS repo.
- **Process model:** one backend process holds the realtime rooms **and** the scheduler. Put a
  reverse proxy (Caddy example provided) in front for TLS, with WebSocket upgrade enabled on
  `/core/api/v1/client/boards/*/ws`.
- **Migrations:** Aerich, run on backend container start. Contributors run `aerich migrate`
  locally and commit the generated SQL.
- **CI (GitHub Actions):**
  - backend: ruff + pytest against service containers (Postgres, Redis);
  - frontend: lint + typecheck + build (added in M1);
  - gitleaks;
  - docker build.

---

# Part II — Frontend

Stack per conventions: **Next.js 16, React 19, TS strict, pnpm, Tailwind v4, shadcn
(new-york/stone), TanStack Query 5, RHF + zod, sonner, next-themes.**

Packages added for this product:
- `yjs` and `y-websocket` (client provider only)
- `perfect-freehand` (pen strokes)
- `jspdf` (PDF export)

Packages removed:
- `convex`, `convex-helpers`
- `@clerk/nextjs`
- `@liveblocks/*`
- `zustand`: the convention says no Zustand, so the rename modal becomes a Context.
- `query-string`, if it ends up unused.

## F1. Page & route inventory

| Route | Group | Protected | Purpose |
|-------|-------|-----------|---------|
| `/login`, `/register`, `/forgot-password`, `/reset-password`, `/verify-email` | `(auth)` | no | auth flows |
| `/oauth/callback/[provider]` | `(auth)` | no | finish OAuth |
| `/invite/[token]`, `/share/[token]` | `(auth)` | soft (redirects to login, then back) | accept invite / join board |
| `/` | — | redirect | → last workspace's dashboard |
| `/w/[slug]` | `(app)` | yes | board grid (search, favourites, templates, new board) |
| `/w/[slug]/settings`, `/w/[slug]/members` | `(app)` | yes | workspace admin |
| `/board/[boardId]` | `(app)` | yes | canvas |
| `/settings/profile` | `(app)` | yes | profile, password |

`proxy.ts` (Next 16's renamed middleware) protects `(app)` routes using the token cookie and refreshes it proactively (ADR-012).
The convention's `portal/` URL prefix is replaced by a `(app)` route group, because
`/portal/board/…` is a poor URL for a product people share links to.

## F2. Component architecture

- `components/ui/`: shadcn primitives, plus convention extensions (`confirm-dialog`,
  `crud-dialog`, `states`, `InputField` family).
- `components/page/`: `workspace-sidebar` (replaces Clerk's `OrganizationList`), `app-header`,
  `workspace-switcher`, `user-menu`.
- `components/custom/boards/`: `board-card`, `board-grid`, `new-board-dialog`,
  `template-picker`, `share-dialog`, `rename-dialog`. These are ported from the current
  `(dashboard)/_components`.
- `components/custom/canvas/`: the heavy tree.

```
BoardPage
└─ RealtimeProvider (Y.Doc + WebsocketProvider + awareness; ticket refresh on reconnect)
   └─ Canvas
      ├─ BoardInfo (title, back, rename)      ├─ Participants (awareness)
      ├─ Toolbar (tools, undo/redo, zoom)     ├─ SelectionTools (colour, layer order, delete)
      ├─ <svg> CameraGroup
      │   ├─ LayerRenderer[] (Rect, Ellipse, Text, Note, Path, Image, Connector, Frame)
      │   ├─ SelectionBox + resize handles    ├─ ConnectorDraft
      │   ├─ CursorsPresence                  └─ CommentPins
      ├─ CommentSidebar / ThreadPopover
      └─ ExportMenu (PNG / PDF / SVG)
```

## F3. State boundaries

| State | Classification | Where | Justification |
|-------|----------------|-------|---------------|
| boards, workspaces, members, threads, templates | server cache | TanStack Query | API data |
| **canvas document** (layers, order) | **shared realtime doc** (new category) | Yjs `Y.Doc` read through `useSyncExternalStore` hooks (`useLayer(id)`, `useLayerIds()`) | must merge concurrent edits. TanStack can't, and Context re-render cost is too high |
| presence (cursor, selection, name, colour) | ephemeral shared | Yjs awareness | not persisted |
| current user, active workspace | global client | React Context (`SessionProvider`) | hydrated from server props |
| canvas mode, camera, tool, colour | local | `useReducer` in `Canvas` | page-scoped |
| rename dialog | global client | Context (replaces the Zustand store) | opened from many cards |

This **deviates from the three-category convention** by adding "shared realtime document". It
will be recorded as an ADR.

## F4. Forms & validation

Forms: login, register, forgot/reset password, profile, change password, create workspace,
invite members, new board, rename board, share link, comment. The zod schemas live in
`lib/schemas/{auth,workspaces,boards,comments}.ts` and use snake_case. Submission follows the
standard RHF → server action → `ActionResult` → toast + invalidate flow.

## F5. Loading & animation strategy

- Dashboard: skeleton grid.
- Canvas: a full-screen loader until Yjs sync completes, then a "Reconnecting…" banner on
  disconnect.
- Product motion: CSS keyframes only. No framer-motion.
- The canvas itself is deliberately **not** animated: no transitions on layer transforms
  (they cause lag while dragging).

## F6. API consumption

REST goes through the standard pipeline (`apiFetch` → `lib/actions/*` → `useQuery` /
`useMutation` + `queryKeys`). The realtime connection is the exception. A server action
`getRealtimeTicket(boardId)` returns the ticket, and the **browser** opens the WebSocket
directly to `NEXT_PUBLIC_WS_URL`. When it reconnects, it fetches a fresh ticket through
`WebsocketProvider`'s `params` hook. Image uploads also go directly from the browser to the
presigned URL.

---

## Milestones

| | Contents | Exit criterion |
|--|---------|----------------|
| **M0** | Monorepo move (`git mv` → `frontend/`), backend scaffold, compose, CI, licence + community files, context | `docker compose up` → `/health` 200; CI green (frontend joins compose in M1) |
| **M1** | Auth (email + OAuth), workspaces, invites, boards CRUD/search/favourites; remove Clerk + Convex | Current prototype's features work self-hosted |
| **M2** | Realtime server (FastAPI WebSocket + `pycrdt`, Postgres-backed), canvas core (shapes, text, notes, pen, select/move/resize, layers, colours, undo/redo, pan/zoom), presence; remove Liveblocks | **v0.1**: two windows co-edit, restart loses nothing |
| **M3** | Connectors, frames, image upload, thumbnails, board sharing roles + links | v0.2 |
| **M4** | Comments, templates, PNG/PDF/SVG export | v0.3 |
| **M5** | Canvas foundations, in five parts. **M5a** shape library, text in shapes, properties panel (stroke, fill opacity, radius, text style). **M5b** copy/paste/duplicate, nudge, lock, group, align/distribute, rotation. **M5c** grid, snapping, guides, zoom controls, fit, minimap, connector styles + labels. **M5d** `Y.Text` notes, find on board, shortcut sheet, follow mode, version history + restore. **M5e** AI layer (per-install provider: Anthropic default, OpenAI-compatible, Ollama) + AI actions (generate notes, summarise, cluster, text → flowchart) | v0.4 |
| **M6** | Sticky-note workshops: bulk create / paste-to-notes, tags + assignees, cluster by colour/tag/author, voting sessions, timer, private mode, reactions, @mentions | v0.5 |
| **M7** | Agile kit: task cards (assignee, status, estimate, due), sprint/Kanban boards, planning poker, dependencies, timeline/roadmap widget | v0.6 |
| **M8** | Charts & data: chart widget (bar/line/pie/area) with a data table + CSV, table widget, org chart from CSV | v0.7 |
| **M9** | Wireframing kit: UI component library, device/browser frames, screen links, presentation mode | v0.8 |
| **M10** | Public REST API + personal access tokens, connector framework (per-install OAuth apps), Google Sheets/Drive first, then Jira, GitHub, Slack; sync into charts and cards | v0.9 |
| **M11** | MCP server (read boards, add notes/shapes, comment, export) for external agents, with live edits through the room manager; built-in assistant on the M5e layer | v1.0 |

**Realtime implementation (ADR-007):** a plain FastAPI `@router.websocket` endpoint. We don't
use `pycrdt-websocket`; owning the handler gives us role filtering and custom events directly.
We implement the y-protocols framing (varint message type → sync step 1 / step 2 / update,
and awareness) ourselves, which is about 150 lines. The server still uses **`pycrdt`** (the
CRDT library itself) to hold each live room's document, compute sync replies from a client's
state vector, and merge updates into snapshots during compaction. Without a server-side CRDT,
the update log could never be compacted.

---

## 16. Open questions

All resolved on 2026-11-30. Q11 came up during M0 verification:

| # | Question | Decision |
|---|----------|----------|
| Q1 | Licence | **MIT** |
| Q2 | Liveblocks key in git history | **Rotate** (owner action); no history rewrite. Commit `36aaec4` allowlisted in `.gitleaks.toml` |
| Q3 | Authz model | `client` persona + fixed workspace/board role enums (ADR-008) |
| Q4 | Email | Pluggable `MAIL_BACKEND=smtp\|resend\|console` (built in M1) |
| Q5 | Storage | Private bucket, presigned URLs, uuid keys (built in M3) |
| Q6 | Deploy | `docker compose` is the primary path; bare-metal documented |
| Q7 | Deps | Dropped `pandas`, `numpy`, `reportlab`, `requests` (and `aiosqlite`) |
| Q8 | Base model | `TimestampedModel` abstract base |
| Q9 | Frontend routes | `(app)` group: `/w/[slug]`, `/board/[id]` |
| Q10 | Legacy data | None migrated; prototype data is discarded |
| Q11 | Dev S3 store (MinIO no longer publishes Docker Hub images) | **SeaweedFS** (ADR-010) |

Later (non-blocking): anonymous view links; Redis fan-out for multi-process realtime; offline
IndexedDB cache; an instance-admin console; notifications/mentions; activity log UI.
