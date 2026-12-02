# Changelog — Boardy

> Append-only record of notable changes, newest first. One entry per meaningful change
> (feature, model, endpoint, integration, migration). Dates are absolute (YYYY-MM-DD).
> Add an entry in the same task that made the change.

## 2026-12-02 (M5d2: collaborative text)
- Sticky notes, text layers and shape labels are now `Y.Text`: people typing in the same note
  at once merge instead of overwriting each other, and remote edits show up while you type,
  with your caret kept in place (ADR-028). Older strings upgrade on first edit.
- New `lib/board/text.ts` (`diffText`, `editText`, caret helpers, `transformOffset`). The editor
  is `contenteditable="plaintext-only"`. `onTextChange` takes `prev` for collaborative fields.
- Verified: tsc, eslint and `next build` pass. Scripted Yjs checks with two real docs: lazy
  upgrade, `toJSON` still a string, concurrent inserts in one note both survive, a stale editor
  doesn't erase a remote edit, BoardStore re-renders on nested text edits, diff and caret
  transforms. **Not browser-verified** (no Docker): caret behaviour under real typing,
  plaintext-only newlines across browsers and IME input still need a browser check.

## 2026-12-02 (M5d1: find, shortcut sheet, follow mode)
- M5d is planned in three parts (ADR-027): Y.Text and version history decisions recorded.
- Find on board (Ctrl/Cmd+F): live matches across notes, text, shape labels, frame titles and
  connector labels, amber highlights, Enter / Shift+Enter to step, camera centres each match.
- Keyboard shortcut sheet (`?` or the navigation bar's keyboard button).
- Follow mode: click an avatar to follow that person's view. Your own camera moves or Esc stop
  it. A coloured frame and banner show while following. Presence carries `viewport`.
- New: `lib/board/find.ts`, `find-bar.tsx`, `shortcut-sheet.tsx`. `Participants` avatars are
  buttons.
- Verified: tsc, eslint and `next build` pass. Scripted find checks (case-insensitive across all
  five text sources, reading order, blank query). They caught a row-grouping bug, now fixed.
  **Not browser-verified** (no Docker in this session). Follow mode in particular needs two
  browsers.

## 2026-12-02 (M5c2: connector styles + labels)
- Connectors get a route (straight / elbow / curved), width, dash, start and end caps (none /
  arrow / dot) and a one-line label at the midpoint (ADR-026). Old connectors look the same.
- Properties panel: a **Line** section for the selection or the connector tool's defaults.
  Double-click a connector (line or label) to edit its label. Copying puts labels into the
  plain-text clipboard. The connector draft line uses the tool colour.
- Export and thumbnails draw the same routes, caps, dashes and labels. Selection and export
  bounds include labels.
- New module `lib/board/connector.ts` (`connectorEnds` moved here from `geometry.ts`;
  `dashArray` from `shapes.ts`); `geometry.hitTestAny`.
- Verified: tsc, eslint and `next build` pass. Scripted geometry checks: the default
  connector ends where the old one did; arrow pull-back; horizontal and vertical elbows; curve
  control points and midpoint; fallback to straight when boxes overlap; dash scaling; line and
  label hit tests; bounds including the label; cap markers. **Not browser-verified:** Docker
  isn't available in this session.

## 2026-12-02 (M5c1: grid, snapping, guides, navigation)
- Dot grid (20 px, coarser when zoomed out) and snap-to-grid toggle. Smart guides to other
  layers' edges and centres while moving and resizing; Ctrl/Cmd skips snapping. New layers snap
  to the grid when snapping is on (ADR-025).
- Navigation bar (bottom left): zoom −/%/+, fit to content, grid/snap/minimap toggles. Minimap
  with click/drag to pan. Shortcuts Shift+1 / Shift+2 (fit all / selection), Ctrl+= / Ctrl+− /
  Ctrl+0.
- Grid, snap, minimap and panel-collapsed are per-user preferences (`hooks/use-stored-flag.ts`).
- New modules `lib/board/camera.ts` and `lib/board/snap.ts`, plus `navigation.tsx`. Moves are
  tracked from the gesture origin (`Translating` state changed).
- Verified: tsc, eslint and `next build` pass. The snap/camera helpers were checked with a
  scripted run (guide snapping, centre alignment, guide beating the grid, grid fallback, handle
  snap, zoom steps, zoom-at-pointer, fit, centre). **Not browser-verified:** Docker wasn't
  available in this session, so the compose stack couldn't be started.

## 2026-12-01 (M5b: editing tools)
- Copy / cut / paste through the system clipboard (across tabs and boards; paste at the
  pointer), duplicate (Ctrl+D), select all, arrow-key nudge (Shift = 10 px) (ADR-024).
- Lock / unlock (Ctrl+Shift+L), group / ungroup (Ctrl+G / Ctrl+Shift+G; clicking a member
  selects the group), align (6 ways) and distribute (across/down) in the panel's Arrange
  section.
- Rotation: a rotate handle on the selection (Shift snaps to 15°), degrees and ±90° in the
  panel. Rotated layers hit-test, resize, select, export and align correctly.
- Backend: `POST /boards/{id}/assets/copy` for pasting images across boards (only images the
  caller may open). Test added; suite 87 passed.
- New module `lib/board/arrange.ts`; rotation geometry in `geometry.ts`.
- Browser-verified: duplicate; rotate 30° (panel); lock blocks nudge + delete; unlock + Shift+→
  moves 30 px; align top (2 items, one rotated); group, click one, both selected; drag moves
  both; copy → paste at the pointer keeps the group; rotate handle → 90°; 12× undo restores
  the board. Fixed in that run: the panel's rotation row overflowed horizontally.

## 2026-12-01 (M5a: shape library + properties panel)
- One "Shapes" toolbar button (Rectangle/Ellipse merged) opens a library of 10 shapes:
  rectangle, ellipse, triangle, diamond, hexagon, star, parallelogram, cylinder, arrow, speech
  bubble (ADR-023). Shapes take a text label (double-click).
- Optional style fields: border colour/width/dash, fill opacity, corner radius, text size, bold,
  italic, alignment, text colour, pen thickness. Old boards look the same. The export renderer
  draws them all too.
- Properties panel docked on the right, collapsible (remembered per browser). It edits the
  selection, or the active tool's defaults (shape/note/text style, pen colour + thickness,
  connector colour) when nothing is selected. It replaces the floating toolbar
  (`selection-tools.tsx` removed) and moves left when comments are open.
- Browser-verified: library menu with previews; a diamond created with a dashed dark border
  from the tool defaults; label typed in; bold + 50% opacity; collapse/expand; the SVG export
  contains the same fill-opacity, stroke, dash and bold label.

## 2026-12-01 (templates carry images)
- Templates now include images (ADR-021). Migration `7_…_m4_template_assets`
  (`board_template_assets`). Save-as-template copies the board's images into the template.
  Creating a board from a template copies them into the board's `assets`. Deleting a template
  deletes its image objects.
- `board_copy.py` refactored into a generic `copy_images()` shared by Duplicate and templates.
  `strip_images` removed.
- Frontend: the save dialog says images are included; the toast only mentions images that
  couldn't be copied.
- Tests: `test_templates_carry_their_images` (the image survives the source going private, and
  the template's copies are deleted with it); suite 86 passed.
- Browser-verified: uploaded an image to a board → saved as a template → the new board from it
  shows the image under its own asset id (200, 400×300 PNG).

## 2026-12-01 (fix: duplicate copies images)
- Duplicate board now copies image assets (ADR-020): new objects under the copy's prefix, new
  `assets` rows, and asset ids rewritten in the copy's Yjs document. Images from boards the
  duplicator can't see are not copied. Copied objects are cleaned up if the transaction fails.
  `DocumentStore.copy` removed.
- Tests: `tests/test_duplicate.py` (3: own images survive the source going private, invisible
  images not copied, boards without images); suite 85 passed.

## 2026-12-01 (M4: templates; realtime keep-alive fix)
- Templates (ADR-019): migration `6_…_m4_board_templates`. Four built-ins in code
  (`template_docs.py`). `GET /templates`, `POST /boards/{id}/save-as-template` (images left out,
  `images_removed` reported), `DELETE /templates/{id}`, and `template_id` on `POST /boards`.
  Workspace purge deletes `templates/{workspace_id}/`.
- Frontend: a "Start from a template" row on the Team boards view (blank + built-ins drawn with
  the shared renderer + workspace templates with delete), and "Save as template" in the board
  menu (name dialog; the toast reports dropped images). Boards with content but no preview get
  one the first time an editor opens them.
- **Bug fix (realtime, since M2):** the server no longer leaves the sender out when it echoes
  awareness. y-websocket closes a socket that receives nothing for 30 s, and its own 15 s
  awareness renewal echoed back is the keep-alive. Anyone alone on a board was reconnecting
  about every 30 s ("Reconnecting…" banner), and the forced reconnect first replayed a used
  ticket (4401). Verified: 70 s alone → 1 ticket, 0 closes. Regression test added.
- Tests: `tests/test_templates.py` (4) + the realtime echo test; suite 82 passed.
- Browser-verified: template row previews; Kanban/Retrospective boards open with their
  content clear of the toolbar; Save as template → it appears in the row → a board made from it
  has the same frames and notes; that board's card gets a preview after just opening it.
- Seen in that run: "Failed to find Server Action" errors from a browser tab that was still
  running the previous frontend build after a redeploy (it needs a reload). That's Next.js
  build-version skew, not a template bug.

## 2026-12-01 (M4: comments)
- Migration `5_…_m4_comments`: `comment_threads`, `comments` (ADR-018). Endpoints: list/create
  threads, resolve/reopen/move, reply, edit (author), delete (author or editor; the last comment
  deletes the thread).
- Realtime: `room_manager.notify_comments_changed` sends WS message type 100 to the board's
  sockets after every change.
- Frontend: comment tool in the toolbar (editors and commenters; a click on a shape pins the
  thread to it), pins and thread popover (`comments-layer.tsx`), comments panel with open /
  resolved tabs and pan-to-thread (`comments-panel.tsx`), and a badge with the open count in
  the top bar. `useBoardConnection(boardId, onCommentsChanged)` handles type 100 and refetches
  after reconnects. `useThreads` / `useCommentActions` in `hooks/use-comments.ts`.
- Tests: `tests/test_comments.py` (lifecycle, validation, roles, WS event); suite 77 passed.
- Browser-verified with two tabs: a comment placed on a shape appears in the other tab live; a
  reply updates the count live; the pin follows the shape when it's moved; resolve hides the
  pin and the count everywhere; the panel lists it under Resolved. Fixed during the run: the
  composer lost focus on open (autoFocus raced the canvas' mousedown), so it now focuses on
  the next animation frame.
- Seen during that run, not yet explained: tab A's undo history recorded two resize gestures
  on the selected rectangle that nobody made on purpose, after a synthetic drag. The comment
  code never writes layers. The board was restored with undo. Worth checking the canvas
  resize-handle pointer handling.

## 2026-12-01 (M4: export)
- Board export to PNG (2×), SVG and PDF from a new Export menu (download icon) in the board's
  top bar, for every role (ADR-017). "Selection only" exports just the selected layers (frame
  contents and connectors included).
- `lib/board/render.ts`: the shared SVG renderer, split out of `thumbnail.ts`. Text wrapping
  now uses `measureText`, and `rasterize` uses a Blob URL. `lib/board/export.ts` handles
  canvas-size limits, PDF page sizing and file names. `export-menu.tsx`; `Info` takes an
  `actions` slot.
- New dependency: `jspdf` 4.2.1 (planned in docs/ARCHITECTURE.md), loaded on demand.
- Browser-verified (production build): PNG 1978×668 (2× the content plus margin); SVG and PDF
  match the canvas; PDF is 1 page of 741.6×250.65 pt with the title metadata; a 1-note
  selection exports 480×480. Downloads were intercepted in the page, so no files were saved.

## 2026-12-01 (M3: avatar uploads)
- Migration `4_…_m3_avatar_key`: `users.avatar_key`. Endpoints `POST /profile/avatar`,
  `POST /profile/avatar/complete`, `DELETE /profile/avatar` (ADR-016). Settings
  `AVATAR_MAX_BYTES` (512 KiB) and `AVATAR_READ_URL_SECONDS` (1 h); rate limit `AVATAR_UPLOAD`.
- All user/member payloads (auth, profile, workspace members, board members) build
  `avatar_url` with `avatar_url(user)`. Account deletion clears the key and deletes
  `avatars/{user_id}/`.
- Refactor: `verify_png_upload` (`src/services/storage/uploads.py`) now shared by thumbnails and
  avatars. `storage_service.read_url` takes an optional expiry.
- Frontend: `lib/avatar.ts` (centre-crop → 256×256 PNG → presigned PUT → complete); an avatar
  picker (upload / change / remove) on the profile tab. It invalidates the profile, workspace
  and board queries so member lists update.
- Tests: `tests/test_avatar.py` (4 tests); full suite 73 passed. Browser-verified: a 400×300
  upload is stored as a 256×256 PNG with the sides cropped, and shows on the profile page, in
  the user menu and in workspace members. Remove → initials, key cleared, object deleted.

## 2026-12-01 (M3: thumbnails, and the M3 record)
- Board preview thumbnails (ADR-015). `POST …/boards/{id}/thumbnail` (presigned PUT, rate limit
  `THUMBNAIL_UPLOAD` 10/min) and `POST …/boards/{id}/thumbnail/complete` (size + PNG magic
  check, row-locked swap, old object deleted). Board rows (workspace list, detail,
  shared-with-me) now return a presigned `thumbnail_url`. Duplicate copies the preview. New
  setting `THUMBNAIL_MAX_BYTES` (1 MiB).
- Storage: `copy()` and `delete_prefix()`. The board purge now deletes the whole
  `{board_id}/` prefix (assets, thumbnails, abandoned uploads) instead of only asset rows' keys.
- Frontend: `lib/board/thumbnail.ts` (layers → SVG → 640×480 PNG; images inlined) and the
  `useThumbnailSync` hook (editors only, after local edits: at most once a minute, on tab
  hide, and on leaving the board). The board card shows the preview, with the placeholder as
  fallback. `layerFontSize` moved to `geometry.ts` (shared by the canvas and thumbnails).
- Tests: `tests/test_thumbnails.py` (5 tests); full suite 69 passed, about 40 s. Ruff, tsc and
  eslint are clean.
- Browser-verified (production build against the compose backend): edit, then leave the board
  → the upload runs on unmount → the card shows the rendered preview (note text, connector
  arrow, shapes). Untouched boards keep the placeholder. Bug found and fixed in that run: the
  dashboard showed the stale list, because it fetched before the unmount upload finished.
  `useThumbnailSync` now invalidates the board lists after a successful upload.
- Recorded what M3 had already shipped (2026-11-30, commits 17225f6 to 5f2be59), which these docs
  were missing: migration `3_…_m3_sharing_assets` (`board_members`, `board_share_links`,
  `assets`); sharing endpoints (members, share links, preview/join, shared-with-me) with the
  share dialog and the `/share/[token]` and `/shared` pages; image assets (presigned
  upload, verify, `/assets/[assetId]` redirect route); canvas frames (carry their contents),
  images and connectors; double-click on frame titles.

## 2026-11-30 (M2b: realtime canvas)
- `useBoardConnection`: Y.Doc + y-websocket 3.1 (`shouldReconnect` off, fresh ticket per
  connect, backoff to 10 s, permanent stop on 4403/4404/4413/4429, `disableBc`), BoardStore,
  per-user UndoManager.
- Canvas: rectangle, ellipse, text, sticky note, pen (perfect-freehand); select, shift-select,
  selection net, move, 8-handle resize (paths scale); colour palette, bring to front / send to
  back, delete; undo/redo (buttons + Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y); pan (wheel), zoom
  (Ctrl/Cmd+wheel at the pointer); double-click to edit text/notes; live cursors with verified
  names, peers' selection outlines, participants; connection banner (connecting /
  reconnecting / closed reason / view only). Read-only mode for non-editors.
- `types/canvas.ts` rewritten (string-enum layer types, hex colours, camera zoom, Presence).
- Backend fix: `compact_idle_documents` crashed (`SELECT DISTINCT … ORDER BY created_at`).
  Fixed with `order_by("board_id")` plus a regression test (52 tests).
- Browser-verified (production build against the compose backend, two tabs): insert; resize;
  undo of a whole drag; redo; pen; colour; delete + undo; zoom anchored at the pointer
  (browser zoom prevented); pan; note editing with non-ASCII text + Escape; persistence across
  reload; cross-tab sync of moves, notes and text; cursor label "Una Friend" (server-verified).
  Bugs found and fixed during that run: dblclick never reached layers (pointer capture);
  BroadcastChannel bypassed the server; undo split drags; Escape swallowed while editing;
  duplicate accessible name; own avatar initials.

## 2026-11-30 (M2a: realtime backend)
- Migration `2_…_m2_board_documents`: `board_documents` (snapshot) + `board_document_updates` (log).
- `POST …/boards/{board_id}/realtime-ticket` and `WS …/boards/{board_id}/ws` (y-websocket
  protocol via pycrdt 0.14.13): sync, presence, viewer write-drop, verified presence identity,
  origin check, size/connection limits, close codes.
- `RoomManager`: in-memory docs, 1 s flush, 30 s grace then compaction, shutdown flush; access
  changes push 4403/4404 to open sockets. Duplicate board copies the document.
- Jobs: `compact_idle_documents` (5 min), `purge_deleted_boards` (daily).
- Settings: `PUBLIC_API_URL`, `REALTIME_*`, `BOARD_PURGE_AFTER_DAYS`. Rate limit `REALTIME_TICKET`.
- Tests: 12 realtime tests (pycrdt clients over the real WS endpoint); suite 50 tests, about 20 s,
  stable over 3 runs.
- Added `websockets==17.4`: plain uvicorn has no WebSocket implementation and rejected every
  upgrade in the container (the test client doesn't use uvicorn, so tests can't see it; a guard
  test now checks it). Verified with real sockets against the container: live sync between two
  clients, replayed ticket → 4401.

## 2026-11-30 (M1b: frontend on our API)
- Frontend rebuilt on Next 16.4 / React 19.3 / Tailwind v4 / shadcn new-york-stone / pnpm, in
  place (`git mv` where files moved). Removed Convex, Clerk, Liveblocks (live cursors return in
  M2), Zustand, and the Tailwind v3/PostCSS/.eslintrc config.
- Data layer: `apiFetch` → `lib/actions/{auth,profile,workspaces,boards}` → TanStack Query;
  `lib/models`, `lib/schemas` (zod, snake_case), `queryKeys`.
- Routes: `(auth)` login/register/forgot/reset/verify/oauth callback; `(app)` `/` (redirect to
  the first workspace), `/w/[slug]` (board grid: search, favourites, create/rename/duplicate/
  delete), `/w/[slug]/members` (roles, transfer, remove, pending invites), `/w/[slug]/settings`
  (rename/leave/delete), `/board/[boardId]` (canvas shell), `/settings/profile`,
  `/invite/[token]`.
- `proxy.ts` auth gate with token refresh; brand colour set to Boardy blue.
- Docker: `frontend/Dockerfile` (standalone, non-root) and a compose `frontend` service. CI:
  frontend lint + tsc + build + image.
- Verified in the browser against the compose backend: register → workspace; create board →
  canvas; rename; favourite; search (no results / case-insensitive); create workspace; invite
  (validation, link, email in Mailpit); members page; invitee flow (signed-out link →
  login?next → register → accept → joined as member, no admin UI); sign-out; container
  frontend reaching `backend:8000`.

## 2026-11-30 (M1a: backend accounts, workspaces, boards)
- Models + migration `1_…_m1_users_workspaces_boards`: users, oauth_accounts, workspaces,
  workspace_members, workspace_invites, boards, board_favorites; `pg_trgm` + title trigram
  index matching Tortoise's `icontains` SQL (verified with EXPLAIN). The generated
  `downgrade` order was fixed by hand.
- Endpoints (see API.md): auth (register/login/refresh/logout, verify email, forgot/reset,
  GitHub/Google OAuth), profile (get/update/password/delete), workspaces, members, invites,
  boards (list/search/favourites, CRUD, duplicate), public config.
- Services: `access` (workspace/board authorization), `oauth`, `workspace`; pluggable email
  (`MAIL_BACKEND=console|smtp|resend`, aiosmtplib) with templates for verification, reset and
  invite; `generators.py` (secrets-based tokens/slugs).
- Security fixes over the scaffold: session cutoff for sign-out-everywhere; bcrypt off the
  event loop, configurable rounds, and a 72-byte limit; timing-safe login for unknown or
  OAuth-only users.
- Compose: backend sends mail to Mailpit over SMTP; optional OAuth env passthrough. CI: a
  model/migration drift check.
- Tests: 38 API tests against real Postgres/Redis (fresh `<db>_test` built from the
  migrations), about 22 s.

## 2026-11-30 (M0 foundation)
- Monorepo: the prototype moved to `frontend/` (`git mv`, history kept); FastAPI backend in
  `backend/`.
- Backend generated from the canonical scaffold, then pruned per ADR-008. Added the
  `TimestampedModel` base, a startup check that refuses a weak `API_SECRET_KEY` when
  `DEBUG=false`, and `/health` returning 503 when degraded (without leaking exception text).
  CORS allows localhost only in DEBUG.
- Root `docker-compose.yml` (Postgres, Redis, MinIO + bucket init, Mailpit, backend) with
  configurable host ports. Backend Dockerfile runs `aerich upgrade` on start.
- CI (`.github/workflows/ci.yml`): backend ruff + aerich upgrade + pytest, Docker build,
  gitleaks. Legacy leaked-key commits allowlisted in `.gitleaks.toml`.
- MIT `LICENSE`, `README.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`.
- Frontend: the Liveblocks secret now comes from `LIVEBLOCKS_SECRET_KEY` (`frontend/.env.example`).
- ADR-007 (FastAPI WebSocket + pycrdt), ADR-008 (deviations), ADR-009 (MIT).
- First Aerich migration `0_20261130115322_init.py` (`activity_logs`, `user_type` default
  `client`).
- Fixed a scaffold bug: `/health` always reported Redis down, because `configs/__init__.py`
  re-exports the `lifespan` function, which shadows the `configs.lifespan` module. Added
  `get_redis_client()`.
- Tortoise 0.25 / redis-py deprecations: `primary_key=`, `db_index=`, `aclose()`.
- MinIO removed from compose (Docker Hub no longer serves `minio/minio` or `minio/mc`). The
  replacement S3 dev store is an open question for M3.
- Verified: `docker compose up --build` on a fresh volume applies migrations; `/health` is 200
  when healthy and 503 when Redis is stopped; `pytest` 2/2; ruff clean; container runs as a
  non-root user.

## 2026-11-30 (design)
- `docs/ARCHITECTURE.md`: v1 design for the FastAPI + Postgres + Yjs rewrite (status:
  designing).
- Project context initialized. SCHEMA, API and ARCHITECTURE describe the **current** Convex
  prototype.
- ADR-001 to ADR-006 recorded.
