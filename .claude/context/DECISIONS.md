# Decisions (ADR log) — Boardy

> Architecture Decision Records. Append a new entry whenever a non-obvious choice is made
> (or reversed). Newest first. Never rewrite history — supersede with a new entry.

## ADR-028: Collaborative text with Y.Text (M5d2)
- **Date:** 2026-12-02
- **Status:** accepted. Supersedes ADR-014's "text is a plain string".
- **Decisions:**
  - Note and text `value` and shape `text` are `Y.Text` under the same keys. New layers are
    created with Y.Text. Existing strings (older boards, paste, server-built templates) are
    upgraded on the first edit (`editText`): the string is replaced by a Y.Text with the same
    content. If two people upgrade the same string at once, the map key is last-writer-wins
    for that one moment, as before.
  - Readers are unchanged: `Y.Map.toJSON()` returns Y.Text as a string, so BoardStore,
    renderers, export, find, clipboard and older clients still see strings. `BoardStore`
    already observes deeply, so edits inside a Y.Text re-render that layer.
  - The editor sends **diffs, not values**: each input is diffed (common prefix/suffix)
    against what that editor last showed, and applied as one delete + insert, with positions
    clamped. An editor that hasn't seen a remote edit yet therefore doesn't erase it.
  - **Remote edits appear while typing:** when the value changes, the editor reads the caret
    offset, rewrites its text and moves the caret past edits made before it
    (`transformOffset`). Our own keystrokes echoing back are skipped. The editable element is
    `contenteditable="plaintext-only"` and is written with `textContent` (newlines stay
    `
`, shown via `pre-wrap`). Text and caret are read with one model, where text nodes,
    `<br>` and blocks map to `
`, so offsets match the stored string.
  - During IME composition, remote edits are held back (rewriting the DOM would break the
    composition) and applied at `compositionend`.
  - Frame titles and connector labels stay plain strings (short, single line).
  - Undo: one typing session is one undo step, as before. UndoManager already covers nested
    types.
- **Consequences:** An older client editing a note writes a plain string over the Y.Text (last
  writer wins); the next edit from a new client upgrades it again. The backend reads only image
  `asset_id`s from documents, so it's unaffected. Not covered: rich formatting inside text.
  Per-span styles would be a later Y.Text attribute change.

## ADR-027: M5d plan; find on board, shortcut sheet, follow mode (M5d1)
- **Date:** 2026-12-02
- **Status:** accepted
- **Decisions (plan, agreed with the user):**
  - M5d ships in three parts: **M5d1** find + shortcut sheet + follow mode (client only),
    **M5d2** `Y.Text`, **M5d3** version history + restore.
  - `Y.Text` covers sticky notes, text layers and shape labels (everything edited in the
    multi-line editor), stored under the existing keys (`value` / `text`). `Y.Map.toJSON`
    turns `Y.Text` into a string, so renderers, export and older clients keep reading it.
    Existing strings are upgraded the first time someone edits them. Frame titles and connector
    labels stay plain strings.
  - Version history is **editors only** (list, preview, name, restore). Restore is a
    **normal live edit**: nobody is disconnected and the restorer can undo it. A "Before
    restore" version is saved first. Auto versions are saved when a room closes and at most
    every 30 min while editing; up to 50 auto versions are kept per board, and named versions
    are never pruned.
- **Decisions (M5d1):**
  - **Find** (Ctrl/Cmd+F, overriding the browser's find, which can't see canvas text):
    case-insensitive substring search over note/text values, shape labels, frame titles and
    connector labels. Results are in reading order: rows (tops within 40 px of a row's first
    item), left to right. All matches are outlined in amber, the current one stronger.
    Typing jumps to the first match; Enter / Shift+Enter step. The camera centres the match,
    zooming out only if it doesn't fit and never zooming in. Matches update live as the board
    changes, but the camera only moves when the user asks.
  - **Shortcut sheet:** `?` or the keyboard button in the navigation bar opens a dialog listing
    the canvas shortcuts. `shortcut-sheet.tsx` has to be kept in sync with the key handler by
    hand.
  - **Follow mode:** every client shares its visible canvas rectangle in awareness
    (`viewport`, trailing 80 ms throttle). Clicking a person's avatar follows them: my camera
    fits their rectangle to my screen on each awareness change (a subscription, not an
    effect). Any camera move of my own (scroll, zoom, fit, minimap, find, comment focus) or
    Esc stops it, as does clicking the avatar again or the person leaving (toast). While
    following, a frame in their colour surrounds the screen and a banner shows "Following
    <name> · Stop". Clients without `viewport` (older builds) show "Waiting for <name> to
    share their view…".
- **Consequences:** Awareness messages now also carry the viewport (about 60 bytes, sent only
  when the camera moves). No document changes.

## ADR-026: Connector styles and labels (M5c2)
- **Date:** 2026-12-02
- **Status:** accepted
- **Decisions:**
  - New optional fields on connector layers: `route` (`straight` | `elbow` | `curved`),
    `stroke_width`, `stroke_dash` (same names and dash pattern as shape borders), `start_cap` /
    `end_cap` (`none` | `arrow` | `dot`) and `label` (one line, up to 80 characters). When
    absent they give the pre-M5c look: straight, 2 px, solid, no start cap, arrow at the end.
  - **Endpoints stay centre-to-edge; per-side anchors are out of scope** (decided with the
    user). Straight lines run between the centres, clipped at the box edges. Elbow and curved
    lines leave from the middle of the facing sides, along the axis with the larger gap
    between the boxes. An elbow bends once at the halfway point, and a curve is a cubic with
    tangents along that axis. If the boxes overlap, both fall back to straight. Endpoints use
    the unrotated box, as before (ADR-024).
  - Caps are SVG markers in canvas units (`markerUnits=userSpaceOnUse`), sized 10 + 2×width
    (14 at 2 px, the old size). Arrows pull the line back by 0.8× their size, so thick lines
    don't poke through the tip and the tip lands on the box edge.
  - The label is a white pill at the line's midpoint (the elbow's middle segment, the curve at
    t = 0.5). Double-click the line or the label to edit; Enter or Escape commits. Double-click
    hit-testing now includes connectors (`hitTestAny`: within 6 screen px of the line, or on
    the label). Selection and export bounds include the label.
  - All geometry lives in `lib/board/connector.ts`, which the canvas, the export/thumbnail
    renderer, selection bounds and hit tests share. `dashArray` moved there from `shapes.ts`
    (re-exported) to avoid an import cycle.
  - The properties panel's **Line** section (route, width, style, start, end) edits the
    selection, or the connector tool's defaults when nothing is selected. Stroke width and
    dash are shared field names, so a mixed selection's Border width also sets its
    connectors' width.
- **Consequences:** As with ADR-023/024, older clients ignore the new fields and draw every
  connector as a straight 2 px arrow without its label. Everyone on a board should run the same
  build.

## ADR-025: Grid, snapping, smart guides and navigation (M5c1)
- **Date:** 2026-12-02
- **Status:** accepted
- **Decisions:**
  - M5c is split in two: **M5c1** (this ADR: grid, snapping, guides, zoom controls, fit,
    minimap, all client-side) and **M5c2** (connector styles + labels: new document fields).
  - **Grid, snap and minimap are per-user view preferences** in localStorage
    (`boardy.canvas.grid|snap|minimap`), not board state. This deliberately does not use the
    Yjs `meta` map that ARCHITECTURE.md §5 reserved for grid settings: one person's toggle
    shouldn't change everyone's view, and viewers can still use it. Grid default on, snap
    and minimap default off.
  - Grid: a 20 px dot grid drawn in screen space (an SVG pattern aligned to the camera). When
    dots would be under 12 px apart it shows every 5th dot. It isn't exported.
  - **Snapping:** smart guides are always on; snap-to-grid is a toggle. While moving, the
    selection's left/centre/right and top/middle/bottom snap to the same lines on box layers
    that are on screen and not moving, within 6 screen px, and the matching lines are drawn in
    pink. A guide beats the grid. Otherwise the grid snaps the selection's top-left. Resize
    snaps the dragged handle the same way (rotated layers don't snap). New layers snap their
    top-left to the grid. Holding **Ctrl/Cmd** during the gesture turns snapping off (Alt was
    rejected: it opens the window menu on Windows). Snap targets are built once per drag.
  - Moves are now tracked as a total offset from the gesture origin, not as per-event deltas,
    so snapping can adjust the total (`CanvasState.Translating` holds origin/applied/start).
  - **Navigation:** a bar at the bottom left, beside the tool column (the right side holds the
    properties and comments panels): zoom −/+ through fixed steps (10–400%), the % label
    resets to 100%, fit to content, grid/snap/minimap toggles. Shortcuts: Shift+1 fit all,
    Shift+2 fit selection, Ctrl/Cmd+= / − zoom, Ctrl/Cmd+0 100% (overriding browser zoom on
    the board page). Fit uses 96 px padding and stops at 200%.
  - **Minimap** (200×140): every box layer as its bounding box plus the visible area, scaled to
    the content bounds joined with the viewport. Click or drag to centre the camera there.
- **Consequences:** No document changes, so no compatibility concerns. Snap targets only
  cover what's on screen, so you can't align to an off-screen layer while dragging (same as
  Figma).

## ADR-024: Editing tools: clipboard, lock, groups, align/distribute, rotation (M5b)
- **Date:** 2026-12-01
- **Status:** accepted
- **Decisions:**
  - **Rotation** is an optional `rotation` (degrees, clockwise) on box layers. x/y/width/height
    stay the unrotated box, turned around its centre. Hit tests rotate the point into the
    layer's frame. Selection net, selection bounds, export bounds and align use the rotated
    bounding box. Resizing a rotated layer happens in its own frame and re-centres, so the
    opposite corner stays fixed (`resizeRotated`). Rotate handle above the box (Shift snaps to
    15°), plus degrees / ±90° in the panel. Frames don't rotate (they hold layers by geometry),
    and connectors attach to the unrotated box (good enough at the centre-to-centre angle).
  - **Lock** is an optional `locked: true`. Locked layers can be selected (by click; the net
    skips them) only to unlock. They don't move, resize, rotate, get edited, restyled or deleted.
    The panel shows just Unlock.
  - **Groups** are an optional `group_id` shared by the members (one level, no nesting).
    Clicking a member selects the group. Move, copy, delete and align treat it as a unit.
  - **Align / distribute** work on units (groups, or single unlocked box layers): 6 alignments
    to the units' joint bounds, plus equal gaps across or down for 3+ units (outer units stay
    put).
  - **Clipboard:** document `copy` / `cut` / `paste` events (no permission prompts; work across
    tabs and boards) carry a JSON payload under `application/x-boardy+json`, plus the layers'
    words as text/plain. An in-memory copy is the fallback. Paste lands centred on the pointer,
    with new ids, connectors re-linked inside the pasted set, group ids renewed, lock cleared.
    Pasting another board's images first calls `POST /boards/{id}/assets/copy`, which copies
    only images the caller may open (the ADR-020 rule) and returns old→new ids.
  - Shortcuts: Ctrl/Cmd+C/X/V/D (D = duplicate, +24 px), Ctrl+G / Ctrl+Shift+G, Ctrl+Shift+L,
    Ctrl+A, arrows nudge 1 px (Shift 10 px). Repeated nudges/rotations within 1 s are one undo
    step.
- **Consequences:** Like ADR-023, older clients ignore the new fields: they draw rotated layers
  unrotated and let locked layers move. Everyone on a board should run the same build.

## ADR-023: Shape library, style fields and the properties panel (M5a)
- **Date:** 2026-12-01
- **Status:** accepted
- **Decisions:**
  - **One `shape` layer type with a `kind`** (triangle, diamond, hexagon, star, parallelogram,
    cylinder, arrow, speech bubble) rather than a type per shape. Rectangle and ellipse keep
    their own types, so existing documents need no migration. Geometry lives in
    `lib/board/shapes.ts` (`shapePath`, `textBox`), shared by the canvas and the SVG renderer
    (export, thumbnails), so the two can't drift apart. Hit-testing stays box-based.
  - **Style fields are optional** on the layer's Y.Map, and absent means today's look: `stroke`,
    `stroke_width`, `stroke_dash`, `fill_opacity` (shapes); `radius` (rectangles); `font_size`,
    `bold`, `italic`, `align`, `text_color` (shapes, text, notes); `text` (a shape's label);
    `size` (pen strokes). Old documents render unchanged. Setting a field back to its default
    deletes it. `styleApplies()` decides which fields a layer takes, and `setStyle` /
    `withStyle` share it.
  - **Properties panel docked on the right** (user request), collapsible (remembered per
    browser in localStorage), replacing the floating toolbar above the selection. It edits a
    list of sample layers: the selection (written to the document), or with nothing selected
    the active tool's defaults (fill, border, opacity, text style, pen colour and thickness,
    connector colour), which new layers are created with. Sections appear only when they apply.
    It moves left while the comments panel is open.
  - Repeated changes of one control within 1 s (dragging a slider) merge into one undo step.
  - One "Shapes" toolbar button opens the library (previews drawn by `shapePath`) and shows
    the last shape picked. Shapes, like notes, get their label by double-click.
  - The automatic font size for shape labels scales with the label area (12–28 px).
- **Consequences:** Clients from before M5a ignore the new fields and the `shape` type (they
  draw nothing for it). Everyone on a board should be on the same build. Rotation, grouping and
  similar tools come in M5b.

## ADR-022: v1 roadmap M5–M11 (scope expansion)
- **Date:** 2026-12-01
- **Status:** accepted (decided by the user)
- **Decision:** Bring into v1 scope, in this order: M5 canvas foundations plus AI (split into
  M5a–M5e), M6 sticky-note workshops, M7 agile kit, M8 charts & data, M9 wireframing kit,
  M10 public API + app connectors (Google Sheets first), M11 MCP server + agents. Agents work
  both ways: external agents act on boards through MCP, and Boardy can call a model itself (a
  per-install provider, so self-hosters bring their own key or a local model).
- **Why this order:** charts, agile and wireframing need M5's shapes and properties; M10's API
  tokens are a prerequisite for MCP (M11); the AI layer lands in M5e so later milestones can use
  it.
- **Not planned:** billing / paid plans. Boardy is MIT-licensed, self-hosted software.
- **Constraint:** features are built in Boardy's own design. The Miro pages used as references
  describe kinds of features, and nothing is copied from them (names, look, assets).

## ADR-021: Templates carry their images
- **Date:** 2026-12-01
- **Status:** accepted (supersedes ADR-019's "images are left out")
- **Decisions:**
  - The duplicate copier (ADR-020) became a generic `copy_images(state, resolve, key_for,
    drop_unavailable)` in `src/services/boards/board_copy.py`: copy each referenced image
    object once, rewrite the layer ids, and let the caller create the rows that fit the
    destination. Duplicate, save-as-template and create-from-template all use it.
  - Template images get their own table, `board_template_assets` (template FK CASCADE,
    storage_key, type, size, dimensions), because an `assets` row must belong to a board.
    Objects live under `templates/{workspace_id}/{template_id}/`. Image layers in a template's
    snapshot reference those ids, and they're never served directly.
  - **Save as template:** images are copied with the same rule as Duplicate (the source board's
    own, or a board the saver can see). Images that can't be copied are **dropped**, along with
    connectors attached to them (`drop_unavailable`), so a template never holds a broken
    reference. `images_removed` counts those (normally 0). The board's preview is reused
    unless something was dropped.
  - **Create from template:** the template's images are copied to `{board_id}/…` as ordinary
    `assets` rows of the new board (uploaded_by = the creator). Storage first, then one
    transaction for the board, snapshot and rows, with copied objects removed if it fails.
  - Deleting a template deletes its prefix, and the workspace purge already removes
    `templates/{workspace_id}/`. Boards made from a template keep their own copies.
  - `strip_images` (template_docs.py) was removed: the copier's `drop_unavailable` replaces it.
- **Consequences:** Each image is stored once per template and once per board made from it.
  Templates saved before this change have no images (they were stripped at the time).

## ADR-020: Duplicating a board copies its images
- **Date:** 2026-12-01
- **Status:** accepted (fixes the Duplicate problem noted in ADR-019)
- **Problem:** Duplicate copied the Yjs document as is, so image layers kept the source
  board's asset ids. Asset reads are checked against the asset's board, so anyone who could
  see the copy but not the source (e.g. after the source went private) got broken images. The
  copy also broke for good once the source was purged (the purge deletes `{board_id}/`).
- **Decisions:**
  - `src/services/boards/board_copy.py` (`BoardCopier`): for each asset referenced by image
    layers, a storage copy to `{copy_id}/{new_id}.{ext}`, a new `assets` row (READY, uploaded_by
    = the duplicator), and the ids rewritten in the copy's document with pycrdt. One copy per
    asset, however many layers use it.
  - An asset of another board (e.g. a board duplicated before this fix) is copied only if the
    duplicator can see that board. Otherwise the reference is left as is: duplicating must never
    expose an image the caller couldn't already open.
  - Storage first, outside the transaction (the copy board's id is pre-generated). Then one
    transaction creates the board, its snapshot and the asset rows. If that fails, the copied
    objects are deleted (`discard`).
  - `DocumentStore.copy` was removed (its only user was Duplicate).
- **Consequences:** Duplicating costs one object copy per distinct image. Boards duplicated
  before this change keep their old references. Templates could now include images with the
  same copier (ADR-019 leaves them out).

## ADR-019: Board templates (M4), superseding the template columns on `boards`
- **Date:** 2026-12-01
- **Status:** accepted (the user chose this over docs/ARCHITECTURE.md's `boards.is_template` +
  `template_scope`)
- **Decisions:**
  - **Workspace templates** are rows in a separate table, `board_templates` (workspace, creator,
    title, a frozen Yjs snapshot, layer count, preview key). Templates are not boards, so board
    lists, search, shared-with-me, sharing, realtime and access checks need no template
    filters.
  - **Built-in templates** (Kanban, Retrospective, Brainstorm, Flowchart) are defined in code
    (`src/services/templates/template_docs.py`) as layer lists and built into a Yjs state with
    pycrdt on demand (cached). They have no workspace and no rows. They're shifted to (120, 120)
    so new boards don't open with content under the toolbar and top bar. `GET /templates`
    returns their layers, and the picker draws previews with the shared renderer (ADR-017).
  - **Creating a board** takes `template_id` (`system:<slug>` or a workspace template's UUID; other
    workspaces' ids → 404) and writes the state as the new board's first snapshot.
  - **Images are left out** of templates: assets belong to their source board and reads are
    checked against it, so they'd be broken in new boards. Saving strips image layers and
    connectors attached to them, and reports `images_removed`. The board's preview is reused
    for the template only when nothing was removed. Copying assets is future work, together
    with the same problem in Duplicate (copied boards keep asset ids their viewers may not be
    able to read).
  - Saving needs an editor who is a workspace member (guests can't copy content into the
    workspace). Deleting needs the creator or a workspace admin, and is a hard delete plus its
    preview object. Workspace purges delete `templates/{workspace_id}/`.
  - Boards that have content but no preview (e.g. just made from a template) get one the first
    time an editor opens them.
- **Consequences:** docs/ARCHITECTURE.md's template columns on `boards` were never built, and
  the doc now points here.

## ADR-018: Comments (M4)
- **Date:** 2026-12-01
- **Status:** accepted
- **Decisions:**
  - Threads and comments live in **Postgres** (`comment_threads`, `comments`), not the Yjs doc:
    queryable, permissioned per role (commenters comment without edit rights; their document
    writes are still dropped), and could notify people later.
  - **Anchor** (JSONB): `{x, y}` always (last known canvas point) plus optional
    `{layer_id, dx, dy}` when placed on a shape. The client draws the pin at the layer's
    position + offset, so it follows moves, and falls back to (x, y) if the layer is deleted.
  - **Roles:** viewers read; commenters and editors create, reply, resolve/reopen and move;
    only the author edits a comment; the author or a board editor deletes it (soft delete).
    Deleting a thread's last comment deletes the thread. Outsiders get 404 for thread and
    comment ids.
  - **Live updates:** after every change the API sends a one-byte WebSocket message, type
    `100` (`MESSAGE_COMMENTS_CHANGED`), to everyone on the board. There's no payload: clients
    refetch through TanStack Query. The client registers it in y-websocket's per-provider
    `messageHandlers` (the supported extension point), so no lib0 decoding is needed. Clients
    also refetch after every (re)connect, since pings sent while offline are lost.
  - **UI:** HTML overlay over the SVG (pins + popover), so textareas, focus and scrolling behave
    normally. A comment tool in the toolbar (editors and commenters), and a panel (open /
    resolved) from the top bar that pans to a thread. Bodies are text nodes (`pre-wrap`),
    never HTML.
  - The list endpoint returns threads with their comments embedded (max 500 threads), not
    paginated: a board's comments are small and the UI needs all open pins at once.
- **Consequences:** A comment change costs each connected client one refetch of the open list.
  Simple, and fine at whiteboard scale.

## ADR-017: Board export (PNG / SVG / PDF) in the browser (M4)
- **Date:** 2026-12-01
- **Status:** accepted
- **Decisions:**
  - Export runs entirely in the browser with the renderer thumbnails already use. The
    thumbnail code was split into `lib/board/render.ts` (layers → standalone SVG, image
    inlining, rasterising) and `thumbnail.ts` (framing + upload). No server endpoint: the client
    has the document, and every role, including viewers, can export what it can already see.
  - Scope: the whole board, or the selection when there is one ("Selection only", on by
    default). A selected frame brings its contents; connectors come along when both ends are
    included. Exported files get 40 units of margin and a white background.
  - **SVG** at 1× (images inlined up to 2048 px). **PNG** at 2×, reduced as needed to stay
    under 8192 px a side and 40 M px in total (browser canvas limits). **PDF** is one page the
    size of the board (1 px = 0.75 pt, capped at the 14 400 pt PDF maximum) with that PNG
    embedded via `jspdf`, which is imported dynamically so it only loads on a PDF export.
  - PDF is **raster, not vector**: text isn't selectable, and it looks exactly like the PNG. A
    vector PDF would need `svg2pdf.js` on top of jspdf. Revisit if people ask for it.
  - Text uses the system font (an SVG drawn as an image can't load the app's Geist web font)
    and now wraps with real metrics (`measureText`) instead of an estimated character width.
    Thumbnails benefit too.
  - `rasterize` draws from a Blob URL instead of a data URL (large boards with inlined images
    make very long data URLs).
- **Consequences:** Exports can differ slightly from the canvas in font and line breaks. Very
  large boards export at reduced PNG/PDF resolution rather than failing.

## ADR-016: Uploaded avatars
- **Date:** 2026-12-01
- **Status:** accepted
- **Decisions:**
  - New column `users.avatar_key` beside `avatar_url`. `avatar_url` stays the OAuth provider's
    external picture; an uploaded avatar wins over it. Every response builds the URL with
    `src/services/storage/avatars.avatar_url(user)`: a presigned GET valid for
    `AVATAR_READ_URL_SECONDS` (1 h, longer than assets because avatars sit in long-lived UI
    like the user menu). If a link lapses, Radix `Avatar` falls back to initials.
  - The browser centre-crops the photo and redraws it as a **256×256 PNG** before uploading.
    Avatars stay small and uniform, re-encoding strips EXIF (including GPS) from phone photos,
    and the server only has to accept PNG (`AVATAR_MAX_BYTES`, 512 KiB).
  - Same upload shape as thumbnails: a fresh key per upload (`avatars/{user_id}/{uuid}.png`,
    built only from the caller's own id), verify then swap under a row lock, delete the old
    object. The PNG check is shared: `src/services/storage/uploads.verify_png_upload`.
  - "Remove" clears both `avatar_key` and `avatar_url`, so it means initials, not "back to the
    GitHub picture". The OAuth picture is only copied in when a provider is first linked.
  - Account deletion deletes the whole `avatars/{user_id}/` prefix (including abandoned uploads).
- **Consequences:** Avatar URLs change on every response, so browsers re-download them after
  refetches (4–5 KB each).

## ADR-015: M3 canvas objects, sharing, storage and thumbnails
- **Date:** 2026-12-01
- **Status:** accepted
- **Decisions:**
  - **New layer types:** `frame` (box + `title`), `image` (`asset_id`, never a URL: read URLs
    expire), `connector` (`from_id`/`to_id`, no geometry of its own). Connectors are drawn
    between their endpoints' current bounds, so they follow moves without extra writes. A
    connector whose endpoint is gone draws nothing.
  - **Frames carry their contents:** layers fully inside a frame when a drag *starts* move with
    it. Membership is computed, not stored, so there's nothing to keep in sync.
  - **Sharing:** explicit `board_members` rows (guests, or raised roles) plus `board_share_links`
    (stored as a token hash, URL shown once, optional expiry 1–365 days, revocable). Joining a
    link grants its role. Board-only guests can't duplicate a board (copying it out of the
    workspace).
  - **Storage:** private bucket. Browsers upload directly with presigned PUT URLs; the API then
    verifies size and magic bytes (not the declared type) and deletes mismatches. Reads use
    short-lived presigned GETs: `<image href="/assets/{id}">` hits a Next route that resolves
    the asset with the user's token and redirects. Keys are `{board_id}/…`, so a board purge
    deletes the whole prefix, including uploads nobody completed.
  - **Thumbnails are rendered in the browser**, not on the server: the editor's client already
    has the document and fonts, and the server would need a headless renderer. The client
    redraws layers into a standalone SVG string (not a clone of the live DOM, which carries
    Tailwind classes and foreignObject text that don't survive rasterising), inlines images as
    data URLs, and rasterises to a 640×480 PNG (half size if over `THUMBNAIL_MAX_BYTES`).
    It uploads at most once a minute, on tab hide and on leaving the board, and only after
    *local* edits (`transaction.local`), so viewers and idle tabs never upload.
  - Each thumbnail upload gets a fresh key (`{board_id}/thumbnails/{uuid}.png`). `complete`
    verifies it, then swaps `boards.thumbnail_key` under a row lock and deletes the old
    object, so the key only ever names a verified PNG. List and detail responses carry a
    presigned `thumbnail_url` (pure signing, no network); the card falls back to the
    placeholder if the URL has expired. Duplicating a board copies the preview server-side.
- **Consequences:** A board's preview is only as fresh as its last editor's session. Boards
  that nobody has edited since M3 keep the placeholder. Text in previews is wrapped by an
  estimated character width, so it can differ slightly from the canvas.

## ADR-014: Canvas client design (M2b)
- **Date:** 2026-11-30
- **Status:** accepted
- **Decisions:**
  - **Doc shape:** `layers: Y.Map<id, Y.Map>` (one Y.Map per layer, so concurrent edits to
    different properties merge) + `layer_order: Y.Array<id>`. Colours are hex strings.
    **Text is a plain string (last writer wins), not Y.Text.** Two people typing in the same note
    at once overwrite each other; upgrading to Y.Text later is a contained change.
  - **Rendering:** SVG with a `BoardStore` snapshot (useSyncExternalStore). Unchanged layers
    keep their identity, so only changed layer components re-render. Cap 5 000 layers
    (docs section 13).
  - **Undo = per user, per gesture:** `Y.UndoManager` tracks only `LOCAL_ORIGIN` transactions;
    `captureTimeout = ∞` with explicit `stopCapturing()` at every gesture/action boundary.
    Time-based grouping (400 ms) split a drag with a pause into several undo steps (found in
    browser testing).
  - **No BroadcastChannel** (`disableBc: true`): same-browser tabs otherwise exchanged presence
    directly, bypassing the server's verified identity and role checks.
  - Pointer capture on the `<svg>` retargets click/dblclick to the svg, so double-click-to-edit
    hit-tests at the svg level.
  - Pen strokes: `perfect-freehand` (MIT); points are stored relative to the layer origin and
    scaled on resize.
  - Ctrl/Cmd+wheel zoom needs a native non-passive `wheel` listener (React's is passive).
  - Inline text editing stops keydown propagation; Escape ends editing explicitly.
- **Consequences:** Same-user tabs show one avatar ("you"). The other tabs' cursors are still drawn.

## ADR-013: Realtime server details (M2a)
- **Date:** 2026-11-30
- **Status:** accepted
- **Decisions:**
  - The WS endpoint **accepts, then validates**, closing with 44xx codes. Rejecting before the
    handshake reaches the browser as 1006 with no code, so the client couldn't tell "fetch a new
    ticket" (4401) from "stop" (4403/4404).
  - The ticket response carries `ws_url`, built from runtime `PUBLIC_API_URL`, so the frontend
    image needs no build-time API URL.
  - Client: stock `y-websocket` 3.1 with `shouldReconnect` → false, plus a wrapper that fetches a
    fresh ticket and calls `connect()` (params can be updated between connects). No custom client
    protocol.
  - **Presence is not trusted:** the server overwrites `user.id`/`user.name` from the ticket and
    a socket can't speak for another socket's client ids, so nobody can impersonate a user.
  - Server-side role enforcement: non-editors' STEP2/UPDATE messages are dropped.
  - Room eviction re-checks for connections under the load lock before dropping a room, so a
    join during compaction isn't orphaned.
  - `websockets` is a required backend dependency: plain uvicorn can't upgrade WebSockets.
  - pycrdt's `Encoder.write_var_string` prefixes the character count, not the UTF-8 byte length,
    so awareness strings are framed manually (a non-ASCII name would corrupt frames). Worth
    reporting upstream.
- **Alternatives:** `pycrdt-websocket` (ADR-007); an own JS provider (unnecessary given
  y-websocket 3.1's updatable params).
- **Consequences:** Rooms are per-process (unchanged constraint). Tests disconnect sockets
  explicitly; the Starlette test client cancels the app task on context exit.

## ADR-012: Frontend on Next 16: proxy.ts, Cache Components, server-only API_URL (M1b)
- **Date:** 2026-11-30
- **Status:** accepted
- **Context:** The canonical scaffold targets Next 16, which renames middleware to `proxy.ts`
  and enables Cache Components by default. With Cache Components, reading `cookies()` or URL
  hooks outside `<Suspense>` is a build error.
- **Decisions:**
  - `proxy.ts` is the only auth gate. It refreshes expired access tokens by calling the API
    directly and sets the cookie on the response and on the forwarded request, so the same
    render already sees the new token. Layouts and pages never read cookies.
  - Routes whose client view reads params (`/w/[slug]`, `/board/[boardId]`, `/invite/[token]`)
    use a server `page.tsx`/`layout.tsx` that wraps the view in `<Suspense>` with a matching
    loading fallback (the "stream" fix). No static members on client components (server
    components see `undefined`).
  - The API base URL is the server-only, runtime `API_URL`. The browser never calls the API in
    M1, so one Docker image works against any backend. This deviates from the convention's
    `NEXT_PUBLIC_API_URL`, which remains as a fallback. M2's WebSocket will need a public WS URL.
  - Live cursors were removed until M2 (owner choice), so the frontend needs no third-party keys.
  - The prototype's Zustand rename store became a React Context (`RenameBoardProvider`).
- **Fixes over the canonical assets (to upstream into the skills library):**
  - `lib/actions/types.ts` asset lacked `run`/`unwrap`/`status`/`fieldErrors` from
    `data-layer.md` (2026-10-24); written per the doc.
  - `InputField` is generic (`Control<T>`, `Path<T>`): react-hook-form 7.92's `Control<T>` is
    no longer assignable to `Control<any>`.
  - The scaffold script's `shadcn init --base-color` flag no longer exists; we used
    `components.json` (new-york/stone) followed by `shadcn add`.
  - `middleware.ts` → `proxy.ts`; the asset's middleware called server actions to set cookies,
    which can't persist from there.
  - Auth assets assumed refresh returns a refresh token; ours doesn't (stateless refresh).
- **Consequences:** Next keeps visited routes mounted but hidden (`<Activity>`), so auth forms
  clear their fields on success so credentials don't linger in the DOM.

## ADR-011: Auth implementation details (M1)
- **Date:** 2026-11-30
- **Status:** accepted
- **Decisions:**
  - **"Sign out everywhere"** uses a per-user cutoff timestamp in Redis
    (`token:denied:cutoff:{user}`, TTL = refresh lifetime). Tokens with `iat <= cutoff` are
    rejected. The template's `deny_all_for_user` only lasted for the access-token TTL, so
    30-day refresh tokens came back to life afterwards; it also blocked new logins.
  - **bcrypt:** cost is now `BCRYPT_ROUNDS` (default 12, at least 10 enforced when
    `DEBUG=false`; tests use 4). Hashing runs in a thread (`*_async`) so it doesn't block the
    event loop, which also serves WebSockets. Passwords over 72 bytes are rejected with a 400
    (bcrypt 5 would raise an error and cause a 500).
  - **Email verification** is a claim in the access token (`email_verified`), refreshed on
    `/auth/refresh`, and enforced only when `REQUIRE_EMAIL_VERIFICATION=true`.
  - **OAuth** links to an existing account only via a provider-verified email; state is
    single-use in Redis (GETDEL).
  - **`users.avatar_url`** (an OAuth avatar URL) replaces the design's `avatar_asset_id` until
    uploads land in M3.
  - **Board access in M1** comes from workspace membership plus visibility; per-board members
    and share links come in M3.
- **Consequences:** A sign-in in the same second as a password reset must be repeated
  (acceptable).

## ADR-010: SeaweedFS as the dev/self-host S3 store (M3)
- **Date:** 2026-11-30
- **Status:** accepted (owner)
- **Context:** MinIO no longer publishes `minio/minio` or `minio/mc` on Docker Hub.
- **Decision:** Add SeaweedFS (Apache-2.0, S3 API) to compose in M3. The backend stays
  provider-agnostic through boto3 with a configurable endpoint (DO Spaces, S3 and R2 also work).
- **Alternatives:** Garage (AGPL, more setup); unmaintained mirrors of old MinIO images.

## ADR-009: MIT licence
- **Date:** 2026-11-30
- **Status:** accepted
- **Decision:** Boardy is released under the MIT licence (`LICENSE`).
- **Alternatives:** AGPL-3.0, which would force anyone hosting a modified version to publish
  their changes. Rejected in favour of maximum adoption.
- **Consequences:** Anyone may run a closed hosted fork.

## ADR-008: Accepted deviations from the shared conventions
- **Date:** 2026-11-30
- **Status:** accepted (owner approved Q3–Q9 in `docs/ARCHITECTURE.md` section 16)
- **Decision:**
  - **Authz:** a single `client` persona plus fixed-enum workspace roles
    (owner/admin/member) and board roles (editor/commenter/viewer), checked in
    `BoardAccessService` / `WorkspaceAccessService`. This is not one of the three canonical
    models.
  - **Email:** pluggable `MAIL_BACKEND=smtp|resend|console` (built in M1).
  - **Storage:** private bucket, presigned PUT/GET, `{board_id}/{uuid}.{ext}` keys, and a
    configurable endpoint (built in M3).
  - **Deploy:** root `docker-compose.yml` is the primary run path. Bare-metal stays
    documented.
  - **Deps:** dropped `pandas`, `numpy`, `reportlab`, `requests` and `aiosqlite`.
  - **Models:** every domain model extends the `TimestampedModel` abstract base
    (`backend/src/libs/base_model.py`).
  - **Frontend:** the `(app)` route group with `/w/[slug]` and `/board/[id]` replaces the
    `portal/` prefix.
  - **Scaffold pruning:** removed the admin persona, the roles table and seeder, the example
    resource, notifications, phone-based client auth and the `random`-based code generators.
- **Consequences:** These are project-level deviations. If any proves generally better, propose
  it as a change to the shared conventions.

## ADR-007: Realtime with FastAPI's own WebSocket + pycrdt (no pycrdt-websocket)
- **Date:** 2026-11-30
- **Status:** accepted; refines ADR-002
- **Context:** The owner pointed out that FastAPI supports WebSockets natively.
- **Decision:**
  - Use a plain `@router.websocket` endpoint, and implement the y-protocols sync and awareness
    framing ourselves.
  - Use `pycrdt` only as the server-side CRDT: hold each live room's document, answer sync
    requests, and merge updates during compaction.
- **Alternatives:**
  - `pycrdt-websocket`: rejected because we'd need to work around it for role filtering and
    custom events.
  - A dumb relay with no server-side CRDT: rejected because the update log could never be
    compacted.
- **Consequences:** About 150 lines of protocol code that we own and must test. The M2 spike
  is no longer needed.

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
- **Status:** accepted (compose as primary path confirmed in ADR-008)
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
- **Status:** accepted (authz shape in ADR-008)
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
  - One Yjs document per board, served inside the backend (transport refined in ADR-007).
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
- **Status:** accepted, with the deviations recorded in ADR-008
- **Decision:** Follow `backend/_shared` and `frontend-web/_shared`. Any deviation needs its own
  ADR.
