"use client";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { getStroke } from "perfect-freehand";
import { EyeIcon, LoaderIcon, MessageSquareIcon, WifiOffIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Hint } from "@/components/ui/hint";
import { useBoardConnection } from "@/hooks/use-board-connection";
import { useRefreshComments, useThreads } from "@/hooks/use-comments";
import { useLayerIds, useLayers, usePeers, useUndoState } from "@/hooks/use-board-store";
import { useStoredFlag } from "@/hooks/use-stored-flag";
import { useThumbnailSync } from "@/hooks/use-thumbnail-sync";
import { useProfile } from "@/hooks/use-workspaces";
import {
  PALETTE,
  colorForUser,
  hitFrameTitle,
  hitTest,
  hitTestAny,
  intersecting,
  pointerToCanvas,
  centerOf,
  resizeRotated,
  selectionBounds as computeSelectionBounds,
  svgPathFromStroke,
} from "@/lib/board/geometry";
import { uploadImage } from "@/lib/board/upload";
import { editText } from "@/lib/board/text";
import { centerOn, clampZoom, fitCamera, stepZoom, visibleRect, zoomAt } from "@/lib/board/camera";
import { findLayers } from "@/lib/board/find";
import { GRID_SIZE, SNAP_DISTANCE, snapBox, snapPoint, snapTargets, snapValue, type Guide, type SnapTargets } from "@/lib/board/snap";
import {
  CLIPBOARD_MIME,
  alignLayers,
  copyPayload,
  distributeLayers,
  expandSelection,
  groupLayers,
  parseClipboard,
  pasteLayers,
  payloadBounds,
  rotateLayers,
  setLocked,
  ungroupLayers,
  withGroup,
  type ClipboardData,
} from "@/lib/board/arrange";
import { copyAssets } from "@/lib/actions/assets";
import {
  deleteLayers,
  imageLayer,
  insertConnector,
  insertLayer,
  newLayer,
  pathFromPoints,
  setStyle,
  withStyle,
  type StylePatch,
  reorderLayers,
  setFill,
  translateLayers,
  updateLayer,
} from "@/lib/board/mutations";
import type { BoardDetail, CommentAnchor, CommentThread } from "@/lib/models";
import { toast } from "sonner";
import { CanvasMode, LayerType, ShapeKind, canRotate, isBox, isShaped, type Camera, type CanvasState, type Layer, type Point, type Presence, type Side, type XYWH } from "@/types/canvas";
import CommentsLayer, { anchorPoint } from "./comments-layer";
import CommentsPanel, { type PanelTab } from "./comments-panel";
import ExportMenu from "./export-menu";
import FindBar from "./find-bar";
import Info from "./info";
import { LayerPreview } from "./layers/layer-preview";
import Navigation from "./navigation";
import { CursorsPresence, Participants } from "./presence";
import { SelectionBox } from "./selection-box";
import PropertiesPanel, { type Arrange, type PropertyPatch } from "./properties-panel";
import ShortcutSheet from "./shortcut-sheet";
import Toolbar from "./toolbar";

const CURSOR_THROTTLE_MS = 32;
const CONNECTOR_COLOR = "#1f2937";

/** Realtime board canvas. Key this component by board id (one Yjs doc per mount). */
export default function Canvas({ board }: { board: BoardDetail }) {
  const refreshComments = useRefreshComments(board.id);
  const { doc, store, undoManager, provider, status, synced, role } = useBoardConnection(board.id, refreshComments);
  const layerIds = useLayerIds(store);
  const layers = useLayers(store);
  const peers = usePeers(provider);
  const { canUndo, canRedo } = useUndoState(undoManager);
  const { data: me } = useProfile();
  const myColor = me ? colorForUser(me.id) : "#2563eb";
  const readOnly = role !== null && role !== "editor";
  const canComment = role === "editor" || role === "commenter";
  useThumbnailSync(board.id, doc, store, role === "editor" && synced, !!board.thumbnail_url);

  const svgRef = useRef<SVGSVGElement>(null);
  const [canvasState, setCanvasState] = useState<CanvasState>({ mode: CanvasMode.None });
  const [camera, setCamera] = useState<Camera>({ x: 0, y: 0, zoom: 1 });
  const [selected, setSelected] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [fill, setFillColor] = useState(PALETTE[0]);
  // Tool defaults (ADR-023): edited in the properties panel when nothing is selected.
  const [shapeStyle, setShapeStyle] = useState<StylePatch>({});
  const [pen, setPen] = useState({ fill: "#1f2937", size: 12 });
  const [connectorColor, setConnectorColor] = useState(CONNECTOR_COLOR);
  const [connectorStyle, setConnectorStyle] = useState<StylePatch>({}); // route, width, dash, caps (ADR-026)
  const [propsCollapsed, setCollapsed] = useStoredFlag("boardy.properties.collapsed", false);
  // Per-user view preferences (ADR-025): not part of the board.
  const [showGrid, setShowGrid] = useStoredFlag("boardy.canvas.grid", true);
  const [snapToGrid, setSnapToGrid] = useStoredFlag("boardy.canvas.snap", false);
  const [showMinimap, setShowMinimap] = useStoredFlag("boardy.canvas.minimap", false);
  const [viewport, setViewport] = useState(() => ({ width: window.innerWidth, height: window.innerHeight }));
  const [guides, setGuides] = useState<Guide[]>([]);
  // ==== find, shortcuts, follow (ADR-027) ====
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState("");
  const [findIndex, setFindIndex] = useState(0);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [following, setFollowing] = useState<string | null>(null); // a user id
  const snapTargetsRef = useRef<SnapTargets | null>(null); // built once per drag
  const lastStyleEdit = useRef<{ key: string; at: number } | null>(null);
  const lastPointer = useRef<Point | null>(null); // paste goes where the pointer is
  const clipboard = useRef<ClipboardData | null>(null); // fallback when the system clipboard is unavailable
  const [pencilDraft, setPencilDraft] = useState<number[][] | null>(null);
  const lastCursorSent = useRef(0);

  // ==== comments (ADR-018) ===================================================
  const [activeThread, setActiveThread] = useState<string | null>(null);
  const [commentDraft, setCommentDraft] = useState<CommentAnchor | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [panelTab, setPanelTab] = useState<PanelTab>("open");
  const openThreads = useThreads(board.id, "open").data;
  const resolvedThreads = useThreads(board.id, "resolved", panelOpen && panelTab === "resolved").data;
  const threads = useMemo(() => [...(openThreads ?? []), ...(resolvedThreads ?? [])], [openThreads, resolvedThreads]);

  // Layers deleted by someone else drop out of our selection automatically.
  const selection = useMemo(() => selected.filter((id) => layers.has(id)), [selected, layers]);
  const selectionSet = useMemo(() => new Set(selection), [selection]);
  const selectionBounds = useMemo(() => computeSelectionBounds(selection, layers), [selection, layers]);
  const singleBox = selection.length === 1 && isBox(layers.get(selection[0]));
  const rotationOfSelected = singleBox ? ((layers.get(selection[0]) as { rotation?: number }).rotation ?? 0) : 0;
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  // ==== presence ===========================================================
  useEffect(() => {
    provider?.awareness.setLocalStateField("user", { color: myColor }); // id/name set by the server
  }, [provider, myColor]);
  useEffect(() => {
    provider?.awareness.setLocalStateField("selection", selection);
  }, [provider, selection]);
  // What I'm looking at, for anyone following me. Trailing throttle: the last position always lands.
  useEffect(() => {
    const t = setTimeout(() => provider?.awareness.setLocalStateField("viewport", visibleRect(camera, viewport)), 80);
    return () => clearTimeout(t);
  }, [provider, camera, viewport]);

  const sendCursor = useCallback(
    (cursor: Point | null) => {
      const now = performance.now();
      if (cursor && now - lastCursorSent.current < CURSOR_THROTTLE_MS) return;
      lastCursorSent.current = now;
      provider?.awareness.setLocalStateField("cursor", cursor);
    },
    [provider],
  );

  const peerOutlines = useMemo(() => {
    const map = new Map<string, string>();
    peers.forEach((p) => p.selection?.forEach((id) => p.user?.color && map.set(id, p.user.color)));
    return map;
  }, [peers]);

  // ==== camera: wheel pans, ctrl/cmd + wheel zooms at the pointer ===========
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault(); // stop browser zoom/scroll; needs a non-passive native listener
      setFollowing(null); // moving yourself ends follow mode
      if (e.ctrlKey || e.metaKey) {
        setCamera((c) => zoomAt(c, c.zoom * (1 - e.deltaY * 0.0015), { x: e.clientX, y: e.clientY }));
      } else {
        setCamera((c) => ({ ...c, x: c.x - e.deltaX, y: c.y - e.deltaY }));
      }
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  }, []);

  useEffect(() => {
    const onResize = () => setViewport({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // ==== navigation (ADR-025) ================================================
  /** Camera moves the user asked for: they end follow mode. */
  const moveCamera = useCallback((next: Camera | ((c: Camera) => Camera)) => {
    setFollowing(null);
    setCamera(next);
  }, []);
  const zoomBy = useCallback(
    (dir: 1 | -1) => moveCamera((c) => zoomAt(c, stepZoom(c.zoom, dir), { x: viewport.width / 2, y: viewport.height / 2 })),
    [moveCamera, viewport],
  );
  const zoomReset = useCallback(() => moveCamera((c) => zoomAt(c, 1, { x: viewport.width / 2, y: viewport.height / 2 })), [moveCamera, viewport]);
  /** Fit the given layers (everything when omitted) on screen; an empty board goes home. */
  const fitTo = useCallback(
    (ids?: string[]) => {
      const b = computeSelectionBounds(ids ?? layerIds, layers);
      moveCamera(b ? fitCamera(b, viewport) : { x: 0, y: 0, zoom: 1 });
    },
    [layerIds, layers, moveCamera, viewport],
  );
  const centerAt = useCallback((p: Point) => moveCamera((c) => centerOn(c, p, viewport)), [moveCamera, viewport]);

  // Follow mode: show the followed person's view, scaled to my screen.
  const followedPeer = following ? peers.find((p) => p.user?.id === following && p.viewport) : undefined;
  const followedName = following ? (peers.find((p) => p.user?.id === following)?.user?.name ?? "Teammate") : "";
  /** Their view scaled to my screen; null until they share one (or they run an older build). */
  const cameraFor = useCallback(
    (v: XYWH | undefined): Camera | null => {
      if (!v || v.width <= 0 || v.height <= 0) return null;
      const zoom = clampZoom(Math.min(viewport.width / v.width, viewport.height / v.height));
      return { zoom, x: viewport.width / 2 - (v.x + v.width / 2) * zoom, y: viewport.height / 2 - (v.y + v.height / 2) * zoom };
    },
    [viewport],
  );
  const follow = (userId: string | null) => {
    setFollowing(userId);
    const next = userId ? cameraFor(peers.find((p) => p.user?.id === userId && p.viewport)?.viewport) : null;
    if (next) setCamera(next);
  };
  // While following, every awareness change moves my camera to their view; stop if they leave.
  useEffect(() => {
    const awareness = provider?.awareness;
    if (!awareness || !following) return;
    const onChange = () => {
      const theirs = [...awareness.getStates().entries()]
        .filter(([clientId]) => clientId !== awareness.clientID)
        .map(([, state]) => state as Partial<Presence>)
        .filter((state) => state.user?.id === following);
      if (theirs.length === 0) {
        setFollowing(null);
        toast.info("The person you were following left the board.");
        return;
      }
      const next = cameraFor(theirs.find((state) => state.viewport)?.viewport);
      if (next) setCamera(next);
    };
    awareness.on("change", onChange);
    return () => awareness.off("change", onChange);
  }, [cameraFor, following, provider]);

  // Find: matches update live as the board changes; the camera moves only when the user asks.
  const findMatches = useMemo(() => (findOpen ? findLayers(layerIds, layers, findQuery) : []), [findOpen, findQuery, layerIds, layers]);
  const findCurrent = findMatches.length ? Math.min(findIndex, findMatches.length - 1) : -1;
  const showLayer = useCallback(
    (id: string) => {
      const b = computeSelectionBounds([id], layers);
      if (!b) return;
      // Centre it; zoom out only if it doesn't fit, and never zoom in past where we are.
      const fits = b.width * camera.zoom < viewport.width - 160 && b.height * camera.zoom < viewport.height - 160;
      moveCamera(fits ? centerOn(camera, { x: b.x + b.width / 2, y: b.y + b.height / 2 }, viewport) : fitCamera(b, viewport, 120, camera.zoom));
    },
    [camera, layers, moveCamera, viewport],
  );
  const onFindQuery = (q: string) => {
    setFindQuery(q);
    setFindIndex(0);
    const first = findLayers(layerIds, layers, q)[0];
    if (first) showLayer(first);
  };
  const onFindStep = (dir: 1 | -1) => {
    if (!findMatches.length) return;
    const next = (findCurrent + dir + findMatches.length) % findMatches.length;
    setFindIndex(next);
    showLayer(findMatches[next]);
  };

  /** Snap targets for a gesture: what's on screen, minus what's moving. */
  const beginSnapping = useCallback(
    (exclude: string[]) => {
      snapTargetsRef.current = snapTargets(layerIds, layers, new Set(exclude), visibleRect(camera, viewport));
    },
    [camera, layerIds, layers, viewport],
  );
  const endSnapping = () => {
    snapTargetsRef.current = null;
    if (guides.length) setGuides([]);
  };

  // ==== actions ============================================================
  /** Run a discrete edit as its own undo step (captureTimeout is infinite; see the hook). */
  const discrete = useCallback(
    (edit: () => void) => {
      undoManager.stopCapturing();
      edit();
      undoManager.stopCapturing();
    },
    [undoManager],
  );

  const removeSelection = useCallback(() => {
    const unlocked = selection.filter((id) => !layers.get(id)?.locked);
    if (readOnly || unlocked.length === 0) return;
    discrete(() => deleteLayers(doc, unlocked));
    setSelected(selection.filter((id) => layers.get(id)?.locked));
  }, [discrete, doc, layers, readOnly, selection]);

  // ==== arrangement (ADR-024) ================================================
  /** Undo steps: repeats of one action within 1 s (nudging, dragging a slider) merge. */
  const mergeableEdit = useCallback(
    (key: string) => {
      const now = performance.now();
      const last = lastStyleEdit.current;
      if (!last || last.key !== key || now - last.at > 1000) undoManager.stopCapturing();
      lastStyleEdit.current = { key, at: now };
    },
    [undoManager],
  );

  const movable = useCallback(
    (ids: string[]) => expandSelection(ids, layerIds, layers).filter((id) => !layers.get(id)?.locked),
    [layerIds, layers],
  );

  const nudge = useCallback(
    (dx: number, dy: number) => {
      const ids = movable(selection);
      if (readOnly || ids.length === 0) return;
      mergeableEdit("nudge");
      translateLayers(doc, ids, dx, dy);
    },
    [doc, mergeableEdit, movable, readOnly, selection],
  );

  /** Paste a payload centred on the pointer (or offset from the original), selecting the copies. */
  const pastePayload = useCallback(
    async (data: ClipboardData, at: "pointer" | "offset") => {
      if (readOnly || data.layers.length === 0) return;
      const b = payloadBounds(data);
      let dx = 24;
      let dy = 24;
      if (b && at === "pointer" && lastPointer.current) {
        dx = lastPointer.current.x - (b.x + b.width / 2);
        dy = lastPointer.current.y - (b.y + b.height / 2);
      }
      // Images from another board need copies on this one, or other viewers couldn't load them.
      let assets: Record<string, string> = {};
      const imageIds = data.layers.flatMap(([, l]) => (l.type === LayerType.Image ? [l.asset_id] : []));
      if (data.board_id !== board.id && imageIds.length) {
        const copied = await copyAssets(board.id, [...new Set(imageIds)].slice(0, 100));
        if (copied.error !== null) toast.error(copied.error);
        else assets = copied.data.assets;
        const missing = imageIds.filter((id) => !assets[id]).length;
        if (missing) toast.info(`${missing} ${missing === 1 ? "image" : "images"} couldn't be copied (no access to the source board).`);
      }
      let created: string[] = [];
      discrete(() => (created = pasteLayers(doc, data, dx, dy, assets)));
      if (created.length === 0) toast.error("The board is full (5,000 layers).");
      else setSelected(created);
    },
    [board.id, discrete, doc, readOnly],
  );

  const duplicateSelection = useCallback(() => {
    if (readOnly || selection.length === 0) return;
    void pastePayload(copyPayload(board.id, selection, layerIds, layers), "offset");
  }, [board.id, layerIds, layers, pastePayload, readOnly, selection]);

  const toggleLock = useCallback(() => {
    if (readOnly || selection.length === 0) return;
    const allLocked = selection.every((id) => layers.get(id)?.locked);
    discrete(() => setLocked(doc, selection, !allLocked));
  }, [discrete, doc, layers, readOnly, selection]);

  const group = useCallback(() => {
    const ids = expandSelection(selection, layerIds, layers).filter((id) => !layers.get(id)?.locked);
    if (readOnly || ids.length < 2) return;
    discrete(() => groupLayers(doc, ids));
  }, [discrete, doc, layerIds, layers, readOnly, selection]);

  const ungroup = useCallback(() => {
    if (readOnly) return;
    discrete(() => ungroupLayers(doc, expandSelection(selection, layerIds, layers)));
  }, [discrete, doc, layerIds, layers, readOnly, selection]);

  // System clipboard: copy/cut/paste events (no permission prompts; works across tabs/boards).
  useEffect(() => {
    const editingText = (e: Event) =>
      !!(e.target as HTMLElement | null)?.closest?.("input, textarea, [contenteditable='true']");
    const onCopy = (e: ClipboardEvent, cut: boolean) => {
      if (editingText(e) || selection.length === 0) return;
      const data = copyPayload(board.id, selection, layerIds, layers);
      clipboard.current = data;
      e.clipboardData?.setData(CLIPBOARD_MIME, JSON.stringify(data));
      // Plain text for other apps: the words on the copied layers.
      const words = data.layers.flatMap(([, l]) =>
        l.type === LayerType.Text || l.type === LayerType.Note
          ? [l.value]
          : isShaped(l) && l.text
            ? [l.text]
            : l.type === LayerType.Connector && l.label
              ? [l.label]
              : [],
      );
      e.clipboardData?.setData("text/plain", words.join("\n"));
      e.preventDefault();
      if (cut) removeSelection();
    };
    const copy = (e: ClipboardEvent) => onCopy(e, false);
    const cut = (e: ClipboardEvent) => !readOnly && onCopy(e, true);
    const paste = (e: ClipboardEvent) => {
      if (editingText(e) || readOnly) return;
      const types = e.clipboardData?.types ?? [];
      const data = parseClipboard(e.clipboardData?.getData(CLIPBOARD_MIME)) ?? (types.length === 0 ? clipboard.current : null);
      if (!data) return; // text/images from elsewhere: bulk paste-to-notes comes in M6
      e.preventDefault();
      void pastePayload(data, "pointer");
    };
    document.addEventListener("copy", copy);
    document.addEventListener("cut", cut);
    document.addEventListener("paste", paste);
    return () => {
      document.removeEventListener("copy", copy);
      document.removeEventListener("cut", cut);
      document.removeEventListener("paste", paste);
    };
  }, [board.id, layerIds, layers, pastePayload, readOnly, removeSelection, selection]);

  const undo = useCallback(() => undoManager.undo(), [undoManager]);
  const redo = useCallback(() => undoManager.redo(), [undoManager]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.closest("input, textarea, [contenteditable='true'], [role='dialog']")) return;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      const arrows: Record<string, [number, number]> = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] };
      if (arrows[key] && selection.length) {
        e.preventDefault(); // don't scroll the page
        const step = e.shiftKey ? 10 : 1;
        nudge(arrows[key][0] * step, arrows[key][1] * step);
        return;
      }
      if (mod && key === "f") {
        e.preventDefault(); // the browser's find can't see text drawn on the canvas
        setFindOpen(true);
        return;
      }
      if (e.key === "?") {
        setShortcutsOpen(true);
        return;
      }
      if (!mod && e.shiftKey && (e.code === "Digit1" || e.code === "Digit2")) {
        e.preventDefault();
        fitTo(e.code === "Digit2" && selection.length ? selection : undefined);
        return;
      }
      if (mod && (key === "=" || key === "+" || key === "-" || key === "0")) {
        e.preventDefault(); // the browser's own page zoom
        if (key === "0") zoomReset();
        else zoomBy(key === "-" ? -1 : 1);
        return;
      }
      if (mod && key === "a") {
        e.preventDefault();
        setSelected(layerIds.filter((id) => !layers.get(id)?.locked));
        return;
      }
      if (mod && key === "d") {
        e.preventDefault(); // the browser's "bookmark page"
        duplicateSelection();
        return;
      }
      if (mod && key === "g") {
        e.preventDefault();
        if (e.shiftKey) ungroup();
        else group();
        return;
      }
      if (mod && e.shiftKey && key === "l") {
        e.preventDefault();
        toggleLock();
        return;
      }
      if (e.key === "Delete" || e.key === "Backspace") removeSelection();
      else if (mod && e.key.toLowerCase() === "z" && !e.shiftKey) {
        e.preventDefault();
        if (!readOnly) undo();
      } else if (mod && (e.key.toLowerCase() === "y" || (e.key.toLowerCase() === "z" && e.shiftKey))) {
        e.preventDefault();
        if (!readOnly) redo();
      } else if (e.key === "Escape") {
        setCommentDraft(null);
        setActiveThread(null);
        setSelected([]);
        setEditingId(null);
        setCanvasState({ mode: CanvasMode.None });
        setGuides([]);
        setFollowing(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [removeSelection, undo, redo, readOnly, selection, nudge, layerIds, layers, duplicateSelection, ungroup, group, toggleLock, fitTo, zoomBy, zoomReset]);

  // ==== pointer state machine ===============================================
  const onBackgroundPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    svgRef.current?.setPointerCapture(e.pointerId);
    const point = pointerToCanvas(e, camera);
    setEditingId(null);
    undoManager.stopCapturing(); // each gesture is its own undo step

    if (canvasState.mode === CanvasMode.Commenting) {
      if (!canComment) return;
      // On a shape: pin to it (the pin follows the shape). Otherwise: pin to the point.
      const hit = hitTest(layerIds, layers, point);
      const target = hit ? layers.get(hit) : undefined;
      setCommentDraft(
        hit && isBox(target)
          ? { x: point.x, y: point.y, layer_id: hit, dx: point.x - target.x, dy: point.y - target.y }
          : { x: point.x, y: point.y },
      );
      setActiveThread(null);
      return;
    }
    setActiveThread(null);

    if (canvasState.mode === CanvasMode.Inserting) {
      if (!readOnly) {
        let id: string | null = null;
        const kind = canvasState.shapeKind ?? ShapeKind.Triangle;
        const at = snapToGrid && !(e.ctrlKey || e.metaKey) ? { x: snapValue(point.x), y: snapValue(point.y) } : point;
        discrete(() => (id = insertLayer(doc, withStyle(newLayer(canvasState.layerType, at, fill, kind), shapeStyle))));
        if (id) setSelected([id]);
      }
      setCanvasState({ mode: CanvasMode.None });
      return;
    }
    if (canvasState.mode === CanvasMode.Pencil) {
      if (!readOnly) setPencilDraft([[point.x, point.y, e.pressure || 0.5]]);
      return;
    }
    if (canvasState.mode === CanvasMode.Connecting) return; // connectors start on a shape
    if (!e.shiftKey) setSelected([]);
    setCanvasState({ mode: CanvasMode.Pressing, origin: point });
  };

  const onLayerPointerDown = useCallback(
    (e: React.PointerEvent, id: string) => {
      if (canvasState.mode === CanvasMode.Pencil || canvasState.mode === CanvasMode.Inserting || canvasState.mode === CanvasMode.Commenting)
        return; // let it reach the canvas
      if (e.button !== 0 || editingId === id) return; // clicks inside the text being edited
      e.stopPropagation();
      svgRef.current?.setPointerCapture(e.pointerId);
      undoManager.stopCapturing();
      setEditingId(null);
      const point = pointerToCanvas(e, camera);
      if (canvasState.mode === CanvasMode.Connecting) {
        if (!readOnly && isBox(layers.get(id))) setCanvasState({ mode: CanvasMode.Connecting, fromId: id, current: point });
        return;
      }
      const clicked = withGroup(id, layerIds, layers); // a group is picked as a whole
      const next = selection.includes(id) ? selection : e.shiftKey ? [...new Set([...selection, ...clicked])] : clicked;
      setSelected(next);
      if (readOnly) return;
      // Frames carry the layers fully inside them, groups move together; locked layers stay put.
      const moving = movable(next);
      if (moving.length) {
        beginSnapping(moving);
        setCanvasState({ mode: CanvasMode.Translating, origin: point, applied: { x: 0, y: 0 }, ids: moving, start: computeSelectionBounds(moving, layers) });
      }
    },
    [beginSnapping, camera, canvasState.mode, editingId, layerIds, layers, movable, readOnly, selection, undoManager],
  );

  const onResizeStart = useCallback(
    (corner: Side, initialBounds: XYWH) => {
      if (readOnly) return;
      undoManager.stopCapturing();
      const layer = layers.get(selection[0]);
      if (!isBox(layer) || layer.locked) return;
      beginSnapping([selection[0]]);
      setCanvasState({
        mode: CanvasMode.Resizing,
        initialBounds,
        corner,
        initialPoints: layer?.type === LayerType.Path ? layer.points : undefined,
        rotation: layer.rotation,
      });
    },
    [beginSnapping, layers, readOnly, selection, undoManager],
  );

  const onRotateStart = useCallback(() => {
    const id = selection[0];
    const layer = layers.get(id);
    if (readOnly || !canRotate(layer) || layer.locked) return;
    undoManager.stopCapturing();
    setCanvasState({ mode: CanvasMode.Rotating, id, center: centerOf(layer) });
  }, [layers, readOnly, selection, undoManager]);

  const onPointerMove = (e: React.PointerEvent) => {
    const point = pointerToCanvas(e, camera);
    lastPointer.current = point;
    sendCursor(point);
    switch (canvasState.mode) {
      case CanvasMode.Pressing:
        if (Math.hypot(point.x - canvasState.origin.x, point.y - canvasState.origin.y) > 5 / camera.zoom) {
          setCanvasState({ mode: CanvasMode.SelectionNet, origin: canvasState.origin, current: point });
        }
        break;
      case CanvasMode.SelectionNet:
        setCanvasState({ ...canvasState, current: point });
        setSelected(intersecting(layerIds, layers, canvasState.origin, point));
        break;
      case CanvasMode.Translating: {
        // Snap the total offset (guides first, then the grid); Ctrl/Cmd skips snapping.
        let dx = point.x - canvasState.origin.x;
        let dy = point.y - canvasState.origin.y;
        let shown: Guide[] = [];
        const targets = snapTargetsRef.current;
        if (canvasState.start && targets && !(e.ctrlKey || e.metaKey)) {
          const box = { ...canvasState.start, x: canvasState.start.x + dx, y: canvasState.start.y + dy };
          const s = snapBox(box, targets, SNAP_DISTANCE / camera.zoom, snapToGrid ? GRID_SIZE : null);
          dx += s.dx;
          dy += s.dy;
          shown = s.guides;
        }
        translateLayers(doc, canvasState.ids, dx - canvasState.applied.x, dy - canvasState.applied.y);
        setCanvasState({ ...canvasState, applied: { x: dx, y: dy } });
        if (shown.length || guides.length) setGuides(shown);
        break;
      }
      case CanvasMode.Resizing: {
        // Rotated boxes don't snap: their handles aren't on the axes the guides use.
        let handle = point;
        const targets = snapTargetsRef.current;
        if (!canvasState.rotation && targets && !(e.ctrlKey || e.metaKey)) {
          const s = snapPoint(point, targets, SNAP_DISTANCE / camera.zoom, snapToGrid ? GRID_SIZE : null);
          handle = s.point;
          if (s.guides.length || guides.length) setGuides(s.guides);
        }
        const next = resizeRotated(canvasState.initialBounds, canvasState.rotation ?? 0, canvasState.corner, handle);
        const { initialBounds: init, initialPoints } = canvasState;
        const points = initialPoints?.map(([x, y, p]) => [
          init.width ? (x * next.width) / init.width : x,
          init.height ? (y * next.height) / init.height : y,
          p,
        ]);
        updateLayer(doc, selection[0], points ? { ...next, points } : next);
        break;
      }
      case CanvasMode.Rotating: {
        // The handle sits above the centre, so "straight up" is 0°. Shift snaps to 15°.
        const { center } = canvasState;
        let deg = (Math.atan2(point.y - center.y, point.x - center.x) * 180) / Math.PI + 90;
        if (e.shiftKey) deg = Math.round(deg / 15) * 15;
        rotateLayers(doc, [canvasState.id], layers, deg);
        break;
      }
      case CanvasMode.Pencil:
        if (pencilDraft && e.buttons === 1) setPencilDraft([...pencilDraft, [point.x, point.y, e.pressure || 0.5]]);
        break;
      case CanvasMode.Connecting:
        if (canvasState.fromId) setCanvasState({ ...canvasState, current: point });
        break;
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    if (canvasState.mode === CanvasMode.Connecting) {
      const target = hitTest(layerIds, layers, pointerToCanvas(e, camera));
      const from = canvasState.fromId;
      if (from && target && target !== from) discrete(() => insertConnector(doc, from, target, connectorColor, connectorStyle));
      setCanvasState({ mode: CanvasMode.Connecting, fromId: null, current: null }); // keep the tool
      return;
    }
    if (canvasState.mode === CanvasMode.Pencil) {
      if (pencilDraft) {
        const layer = pathFromPoints(pencilDraft, pen.fill, pen.size);
        if (layer) discrete(() => insertLayer(doc, layer));
        setPencilDraft(null);
      }
      return; // stay in pencil mode for the next stroke
    }
    setCanvasState({ mode: CanvasMode.None });
    endSnapping();
    undoManager.stopCapturing();
  };

  const onDoubleClick = useCallback(
    (id: string) => {
      const layer = layers.get(id);
      const editable =
        layer?.type === LayerType.Text ||
        layer?.type === LayerType.Note ||
        layer?.type === LayerType.Frame ||
        layer?.type === LayerType.Connector || // its label
        isShaped(layer);
      if (readOnly || !editable || layer?.locked) return;
      undoManager.stopCapturing(); // the editing session becomes one undo step
      setSelected([id]);
      setEditingId(id);
    },
    [layers, readOnly, undoManager],
  );

  // Pointer capture on the <svg> retargets click/dblclick to the svg itself, so a layer's own
  // onDoubleClick never fires: hit-test the topmost layer under the pointer instead.
  const onSvgDoubleClick = (e: React.MouseEvent) => {
    const p = pointerToCanvas(e, camera);
    // Connectors count too (their line or label); titles sit above the frame's box.
    const hit = hitTestAny(layerIds, layers, p, 6 / camera.zoom) ?? hitFrameTitle(layerIds, layers, p);
    if (hit) onDoubleClick(hit);
  };

  // Text/notes edit `value`; frames edit their `title`; shapes their `text`; connectors `label`.
  // Notes, text and shape labels are Y.Text and arrive with `prev`: applied as a diff (ADR-028).
  const onTextChange = useCallback(
    (id: string, text: string, prev?: string) => {
      const layer = layers.get(id);
      if (prev !== undefined && (isShaped(layer) || layer?.type === LayerType.Text || layer?.type === LayerType.Note)) {
        editText(doc, id, isShaped(layer) ? "text" : "value", prev, text);
        return;
      }
      updateLayer(
        doc,
        id,
        layer?.type === LayerType.Frame ? { title: text } : isShaped(layer) ? { text } : layer?.type === LayerType.Connector ? { label: text } : { value: text },
      );
    },
    [doc, layers],
  );

  // ==== properties panel (ADR-023) =========================================
  /** What the panel edits: the selection, or a preview of the active tool's defaults. */
  const toolSample = useMemo((): { title: string; layer: Layer } | null => {
    const box = { x: 0, y: 0, width: 120, height: 120 };
    if (canvasState.mode === CanvasMode.Pencil) return { title: "Pen", layer: { type: LayerType.Path, ...box, fill: pen.fill, size: pen.size, points: [] } };
    if (canvasState.mode === CanvasMode.Connecting)
      return { title: "Connector", layer: withStyle({ type: LayerType.Connector, from_id: "", to_id: "", fill: connectorColor }, connectorStyle) };
    if (canvasState.mode !== CanvasMode.Inserting || canvasState.layerType === LayerType.Frame) return null;
    const layer = withStyle(newLayer(canvasState.layerType, { x: 0, y: 0 }, fill, canvasState.shapeKind ?? ShapeKind.Triangle), shapeStyle);
    const names: Record<string, string> = { rectangle: "Rectangle", ellipse: "Ellipse", text: "Text", note: "Sticky note" };
    const name = layer.type === LayerType.Shape ? layer.kind.charAt(0).toUpperCase() + layer.kind.slice(1) : names[layer.type];
    return { title: `${name} (new)`, layer };
  }, [canvasState, connectorColor, connectorStyle, fill, pen, shapeStyle]);

  const selectedLayers = useMemo(() => selection.map((id) => layers.get(id)).filter((l): l is Layer => !!l), [selection, layers]);

  const onPropertyChange = useCallback(
    (patch: PropertyPatch) => {
      const { fill: newFill, ...style } = patch;
      if (selectedLayers.length === 0) {
        // Tool defaults: the next layer this tool creates gets them.
        if (canvasState.mode === CanvasMode.Pencil) setPen((p) => ({ fill: newFill ?? p.fill, size: style.size ?? p.size }));
        else if (canvasState.mode === CanvasMode.Connecting) {
          if (newFill) setConnectorColor(newFill);
          if (Object.keys(style).length) setConnectorStyle((cur) => ({ ...cur, ...style }));
        }
        else {
          if (newFill) setFillColor(newFill);
          if (Object.keys(style).length) setShapeStyle((cur) => ({ ...cur, ...style }));
        }
        return;
      }
      // Repeated changes of one control (dragging a slider) merge into a single undo step.
      const key = Object.keys(patch).join(",");
      const now = performance.now();
      const last = lastStyleEdit.current;
      if (!last || last.key !== key || now - last.at > 1000) undoManager.stopCapturing();
      lastStyleEdit.current = { key, at: now };
      if (newFill) {
        setFillColor(newFill);
        setFill(doc, selection, newFill);
      }
      if (Object.keys(style).length) setStyle(doc, selection, style, layers);
    },
    [canvasState.mode, doc, layers, selectedLayers.length, selection, undoManager],
  );

  const arrangeActions = useMemo((): Arrange => {
    const unitCount = new Set(selectedLayers.filter((l) => isBox(l) && !l.locked).map((l, i) => l.group_id ?? `solo-${i}`)).size;
    const single = selectedLayers.length === 1 && canRotate(selectedLayers[0]) ? selectedLayers[0] : null;
    return {
      onFront: () => discrete(() => reorderLayers(doc, selection, "front")),
      onBack: () => discrete(() => reorderLayers(doc, selection, "back")),
      onDelete: removeSelection,
      locked: selectedLayers.length > 0 && selectedLayers.every((l) => l.locked),
      onLock: (lock) => discrete(() => setLocked(doc, selection, lock)),
      grouped: selectedLayers.some((l) => l.group_id),
      onGroup: selectedLayers.length > 1 ? group : undefined,
      onUngroup: ungroup,
      onAlign: unitCount >= 2 ? (how) => discrete(() => alignLayers(doc, selection, layers, how)) : undefined,
      onDistribute: unitCount >= 3 ? (axis) => discrete(() => distributeLayers(doc, selection, layers, axis)) : undefined,
      rotation: single && isBox(single) ? (single.rotation ?? 0) : undefined,
      onRotate: single
        ? (deg, relative) => {
            mergeableEdit("rotate");
            rotateLayers(doc, selection, layers, deg, relative);
          }
        : undefined,
    };
  }, [discrete, doc, group, layers, mergeableEdit, removeSelection, selectedLayers, selection, ungroup]);

  const onImageChosen = async (file: File | undefined) => {
    if (!file || readOnly) return;
    setUploading(true);
    try {
      const { assetId, width, height } = await uploadImage(board.id, file);
      const center = pointerToCanvas({ clientX: window.innerWidth / 2, clientY: window.innerHeight / 2 }, camera);
      let id: string | null = null;
      discrete(() => (id = insertLayer(doc, imageLayer(assetId, center, width, height))));
      if (id) setSelected([id]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = ""; // allow re-choosing the same file
    }
  };
  const endEditing = useCallback(() => {
    undoManager.stopCapturing();
    setEditingId(null);
  }, [undoManager]);

  const cursor =
    canvasState.mode === CanvasMode.Pencil ||
    canvasState.mode === CanvasMode.Inserting ||
    canvasState.mode === CanvasMode.Connecting ||
    canvasState.mode === CanvasMode.Commenting
      ? "crosshair"
      : "default";
  const connectDraft =
    canvasState.mode === CanvasMode.Connecting && canvasState.fromId && canvasState.current ? canvasState : null;
  const draftFrom = connectDraft ? layers.get(connectDraft.fromId!) : undefined;

  return (
    <main className="relative h-screen w-full touch-none overflow-hidden bg-neutral-100 select-none dark:bg-neutral-900">
      <Info
        board={board}
        actions={
          <>
            <Hint label="Comments" sideOffset={10}>
              <Button
                variant="ghost"
                size="icon"
                aria-label={openThreads?.length ? `Comments (${openThreads.length} open)` : "Comments"}
                aria-pressed={panelOpen}
                className="relative"
                onClick={() => setPanelOpen((o) => !o)}
              >
                <MessageSquareIcon />
                {!!openThreads?.length && (
                  <span className="absolute top-0.5 right-0.5 rounded-full bg-blue-600 px-1 text-[10px] leading-4 text-white">{openThreads.length}</span>
                )}
              </Button>
            </Hint>
            <ExportMenu title={board.title} store={store} selection={selection} />
          </>
        }
      />
      <Participants peers={peers} me={me ? { id: me.id, name: me.full_name, color: myColor } : null} following={following} onFollow={follow} />
      {following && (
        <>
          {/* A frame in their colour around the screen while following. */}
          <div className="pointer-events-none absolute inset-0 border-4" style={{ borderColor: followedPeer?.user?.color ?? "#2563eb" }} aria-hidden />
          <div
            role="status"
            className="absolute top-16 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium text-white shadow-md"
            style={{ backgroundColor: followedPeer?.user?.color ?? "#2563eb" }}
          >
            {followedPeer ? `Following ${followedName}` : `Waiting for ${followedName} to share their view…`}
            <button type="button" className="rounded bg-white/20 px-1.5 text-xs hover:bg-white/30" onClick={() => setFollowing(null)}>
              Stop (Esc)
            </button>
          </div>
        </>
      )}
      {findOpen && (
        <FindBar
          query={findQuery}
          onQuery={onFindQuery}
          count={findMatches.length}
          index={findCurrent}
          onStep={onFindStep}
          onClose={() => setFindOpen(false)}
        />
      )}
      <ShortcutSheet open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
      <Toolbar
        canvasState={canvasState}
        setCanvasState={setCanvasState}
        canUndo={canUndo && !readOnly}
        canRedo={canRedo && !readOnly}
        undo={undo}
        redo={redo}
        readOnly={readOnly}
        canComment={canComment}
        uploading={uploading}
        onImage={() => fileInputRef.current?.click()}
      />
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        className="hidden"
        aria-hidden
        tabIndex={-1}
        onChange={(e) => onImageChosen(e.target.files?.[0])}
      />
      {!readOnly && (selectedLayers.length > 0 || toolSample) && (
        <PropertiesPanel
          title={
            selectedLayers.length > 1
              ? `${selectedLayers.length} items`
              : selectedLayers.length === 1
                ? layerTitle(selectedLayers[0])
                : toolSample!.title
          }
          items={selectedLayers.length ? selectedLayers : [toolSample!.layer]}
          onChange={onPropertyChange}
          arrange={
            selectedLayers.length
              ? arrangeActions
              : undefined
          }
          collapsed={propsCollapsed}
          onCollapsedChange={setCollapsed}
          right={panelOpen ? 336 : 8}
        />
      )}
      <ConnectionBanner status={status} synced={synced} readOnly={readOnly} />
      <Navigation
        camera={camera}
        viewport={viewport}
        layerIds={layerIds}
        layers={layers}
        onZoomIn={() => zoomBy(1)}
        onZoomOut={() => zoomBy(-1)}
        onZoomReset={zoomReset}
        onFit={() => fitTo()}
        onCenter={centerAt}
        grid={showGrid}
        onGrid={setShowGrid}
        snap={snapToGrid}
        onSnap={setSnapToGrid}
        minimap={showMinimap}
        onMinimap={setShowMinimap}
        onShortcuts={() => setShortcutsOpen(true)}
      />

      <svg
        ref={svgRef}
        className="h-screen w-screen"
        style={{ cursor }}
        aria-label={`${board.title} canvas`}
        onPointerDown={onBackgroundPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onDoubleClick={onSvgDoubleClick}
        onPointerLeave={() => sendCursor(null)}
      >
        {showGrid && <GridBackground camera={camera} />}
        <g style={{ transform: `translate(${camera.x}px, ${camera.y}px) scale(${camera.zoom})`, transformOrigin: "0 0" }}>
          {layerIds.map((id) => (
            <LayerPreview
              key={id}
              id={id}
              store={store}
              outline={peerOutlines.get(id)}
              editing={editingId === id}
              selected={selectionSet.has(id)}
              onPointerDown={onLayerPointerDown}
              onTextChange={onTextChange}
              onEditEnd={endEditing}
            />
          ))}
          {selectionBounds && (
            <SelectionBox
              bounds={singleBox ? (layers.get(selection[0]) as XYWH) : selectionBounds}
              rotation={singleBox ? rotationOfSelected : 0}
              zoom={camera.zoom}
              showHandles={singleBox && !readOnly}
              locked={selection.every((id) => layers.get(id)?.locked)}
              onResizeStart={onResizeStart}
              onRotateStart={singleBox && !readOnly && canRotate(layers.get(selection[0])) ? onRotateStart : undefined}
            />
          )}
          {canvasState.mode === CanvasMode.SelectionNet && (
            <rect
              className="fill-blue-500/5 stroke-blue-500"
              strokeWidth={1 / camera.zoom}
              x={Math.min(canvasState.origin.x, canvasState.current.x)}
              y={Math.min(canvasState.origin.y, canvasState.current.y)}
              width={Math.abs(canvasState.origin.x - canvasState.current.x)}
              height={Math.abs(canvasState.origin.y - canvasState.current.y)}
            />
          )}
          {pencilDraft && pencilDraft.length > 1 && (
            <path d={svgPathFromStroke(getStroke(pencilDraft, { size: pen.size, thinning: 0.5, smoothing: 0.5, streamline: 0.5 }))} fill={pen.fill} />
          )}
          {connectDraft && isBox(draftFrom) && (
            <line
              className="pointer-events-none"
              x1={draftFrom.x + draftFrom.width / 2}
              y1={draftFrom.y + draftFrom.height / 2}
              x2={connectDraft.current!.x}
              y2={connectDraft.current!.y}
              stroke={connectorColor}
              strokeWidth={2 / camera.zoom}
              strokeDasharray={`${6 / camera.zoom} ${4 / camera.zoom}`}
            />
          )}
          {findMatches.map((id, i) => {
            const b = computeSelectionBounds([id], layers);
            if (!b) return null;
            const pad = 6 / camera.zoom;
            return (
              <rect
                key={`find-${id}`}
                className={i === findCurrent ? "pointer-events-none fill-amber-400/15 stroke-amber-500" : "pointer-events-none fill-none stroke-amber-400"}
                strokeWidth={(i === findCurrent ? 3 : 1.5) / camera.zoom}
                x={b.x - pad}
                y={b.y - pad}
                width={b.width + pad * 2}
                height={b.height + pad * 2}
                rx={4 / camera.zoom}
              />
            );
          })}
          {guides.map((g, i) => (
            <line
              key={i}
              className="pointer-events-none stroke-pink-500"
              strokeWidth={1 / camera.zoom}
              x1={g.axis === "x" ? g.at : g.from}
              x2={g.axis === "x" ? g.at : g.to}
              y1={g.axis === "x" ? g.from : g.at}
              y2={g.axis === "x" ? g.to : g.at}
            />
          ))}
          <CursorsPresence peers={peers} camera={camera} />
        </g>
      </svg>
      <CommentsLayer
        boardId={board.id}
        threads={threads}
        layers={layers}
        camera={camera}
        activeId={activeThread}
        onActivate={(id) => {
          setCommentDraft(null);
          setActiveThread(id);
        }}
        draft={commentDraft}
        onDraftDone={() => setCommentDraft(null)}
        canComment={canComment}
      />
      {panelOpen && (
        <CommentsPanel
          boardId={board.id}
          tab={panelTab}
          onTab={setPanelTab}
          openThreads={openThreads ?? []}
          activeId={activeThread}
          onFocus={(t: CommentThread) => {
            const p = anchorPoint(t.anchor, layers);
            centerAt(p);
            setCommentDraft(null);
            setActiveThread(t.id);
          }}
          onClose={() => setPanelOpen(false)}
        />
      )}
    </main>
  );
}

function ConnectionBanner({ status, synced, readOnly }: { status: ReturnType<typeof useBoardConnection>["status"]; synced: boolean; readOnly: boolean }) {
  let text: string | null = null;
  let Icon = LoaderIcon;
  if (status.kind === "closed") {
    text = status.reason;
    Icon = WifiOffIcon;
  } else if (status.kind === "reconnecting") text = "Reconnecting… your changes are kept and will sync.";
  else if (!synced) text = "Connecting…";
  else if (readOnly) {
    text = "View only";
    Icon = EyeIcon;
  }
  if (!text) return null;
  const spinning = Icon === LoaderIcon;
  return (
    <div role="status" className="bg-background absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-md border px-3 py-2 text-sm shadow-md">
      <Icon className={spinning ? "size-4 animate-spin" : "size-4"} />
      {text}
    </div>
  );
}

/** Dot grid in screen space, aligned to canvas multiples of GRID_SIZE. At low zoom it shows
 * every 5th line instead, so the dots never get denser than about 12 px apart. */
function GridBackground({ camera }: { camera: Camera }) {
  const id = useId();
  let step = GRID_SIZE * camera.zoom;
  while (step < 12) step *= 5;
  return (
    <>
      <defs>
        <pattern id={id} patternUnits="userSpaceOnUse" width={step} height={step} x={camera.x - step / 2} y={camera.y - step / 2}>
          <circle cx={step / 2} cy={step / 2} r={1} className="fill-neutral-300 dark:fill-neutral-700" />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${id})`} className="pointer-events-none" />
    </>
  );
}

function layerTitle(layer: Layer): string {
  if (layer.type === LayerType.Shape) return layer.kind.charAt(0).toUpperCase() + layer.kind.slice(1);
  const names: Record<string, string> = {
    rectangle: "Rectangle",
    ellipse: "Ellipse",
    text: "Text",
    note: "Sticky note",
    path: "Drawing",
    frame: "Frame",
    image: "Image",
    connector: "Connector",
  };
  return names[layer.type] ?? "Layer";
}
