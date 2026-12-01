"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getStroke } from "perfect-freehand";
import { EyeIcon, LoaderIcon, MessageSquareIcon, WifiOffIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Hint } from "@/components/ui/hint";
import { useBoardConnection } from "@/hooks/use-board-connection";
import { useRefreshComments, useThreads } from "@/hooks/use-comments";
import { useLayerIds, useLayers, usePeers, useUndoState } from "@/hooks/use-board-store";
import { useThumbnailSync } from "@/hooks/use-thumbnail-sync";
import { useProfile } from "@/hooks/use-workspaces";
import {
  PALETTE,
  colorForUser,
  frameContents,
  hitFrameTitle,
  hitTest,
  intersecting,
  pointerToCanvas,
  resizeBounds,
  selectionBounds as computeSelectionBounds,
  svgPathFromStroke,
} from "@/lib/board/geometry";
import { uploadImage } from "@/lib/board/upload";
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
import { CanvasMode, LayerType, ShapeKind, isBox, isShaped, type Camera, type CanvasState, type Layer, type Point, type Side, type XYWH } from "@/types/canvas";
import CommentsLayer, { anchorPoint } from "./comments-layer";
import CommentsPanel, { type PanelTab } from "./comments-panel";
import ExportMenu from "./export-menu";
import Info from "./info";
import { LayerPreview } from "./layers/layer-preview";
import { CursorsPresence, Participants } from "./presence";
import { SelectionBox } from "./selection-box";
import PropertiesPanel, { type PropertyPatch } from "./properties-panel";
import Toolbar from "./toolbar";

const CURSOR_THROTTLE_MS = 32;
const MIN_ZOOM = 0.1;
const MAX_ZOOM = 4;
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
  const [propsCollapsed, setPropsCollapsed] = useState(() => {
    try {
      return localStorage.getItem("boardy.properties.collapsed") === "1";
    } catch {
      return false;
    }
  });
  const lastStyleEdit = useRef<{ key: string; at: number } | null>(null);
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
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  // ==== presence ===========================================================
  useEffect(() => {
    provider?.awareness.setLocalStateField("user", { color: myColor }); // id/name set by the server
  }, [provider, myColor]);
  useEffect(() => {
    provider?.awareness.setLocalStateField("selection", selection);
  }, [provider, selection]);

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
      if (e.ctrlKey || e.metaKey) {
        setCamera((c) => {
          const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, c.zoom * (1 - e.deltaY * 0.0015)));
          return { zoom, x: e.clientX - ((e.clientX - c.x) * zoom) / c.zoom, y: e.clientY - ((e.clientY - c.y) * zoom) / c.zoom };
        });
      } else {
        setCamera((c) => ({ ...c, x: c.x - e.deltaX, y: c.y - e.deltaY }));
      }
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  }, []);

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
    if (readOnly || selection.length === 0) return;
    discrete(() => deleteLayers(doc, selection));
    setSelected([]);
  }, [discrete, doc, readOnly, selection]);

  const undo = useCallback(() => undoManager.undo(), [undoManager]);
  const redo = useCallback(() => undoManager.redo(), [undoManager]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.closest("input, textarea, [contenteditable='true'], [role='dialog']")) return;
      const mod = e.ctrlKey || e.metaKey;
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
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [removeSelection, undo, redo, readOnly]);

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
        discrete(() => (id = insertLayer(doc, withStyle(newLayer(canvasState.layerType, point, fill, kind), shapeStyle))));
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
      const next = selection.includes(id) ? selection : e.shiftKey ? [...selection, id] : [id];
      setSelected(next);
      if (readOnly) return;
      // Frames carry the layers fully inside them (decided once, at drag start).
      const moving = new Set(next);
      for (const sid of next) {
        const l = layers.get(sid);
        if (l?.type === LayerType.Frame) frameContents(l, sid, layerIds, layers).forEach((c) => moving.add(c));
      }
      setCanvasState({ mode: CanvasMode.Translating, current: point, ids: [...moving] });
    },
    [camera, canvasState.mode, editingId, layerIds, layers, readOnly, selection, undoManager],
  );

  const onResizeStart = useCallback(
    (corner: Side, initialBounds: XYWH) => {
      if (readOnly) return;
      undoManager.stopCapturing();
      const layer = layers.get(selection[0]);
      if (!isBox(layer)) return;
      setCanvasState({
        mode: CanvasMode.Resizing,
        initialBounds,
        corner,
        initialPoints: layer?.type === LayerType.Path ? layer.points : undefined,
      });
    },
    [layers, readOnly, selection, undoManager],
  );

  const onPointerMove = (e: React.PointerEvent) => {
    const point = pointerToCanvas(e, camera);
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
      case CanvasMode.Translating:
        translateLayers(doc, canvasState.ids, point.x - canvasState.current.x, point.y - canvasState.current.y);
        setCanvasState({ ...canvasState, current: point });
        break;
      case CanvasMode.Resizing: {
        const next = resizeBounds(canvasState.initialBounds, canvasState.corner, point);
        const { initialBounds: init, initialPoints } = canvasState;
        const points = initialPoints?.map(([x, y, p]) => [
          init.width ? (x * next.width) / init.width : x,
          init.height ? (y * next.height) / init.height : y,
          p,
        ]);
        updateLayer(doc, selection[0], points ? { ...next, points } : next);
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
      if (from && target && target !== from) discrete(() => insertConnector(doc, from, target, connectorColor));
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
    undoManager.stopCapturing();
  };

  const onDoubleClick = useCallback(
    (id: string) => {
      const layer = layers.get(id);
      const editable = layer?.type === LayerType.Text || layer?.type === LayerType.Note || layer?.type === LayerType.Frame || isShaped(layer);
      if (readOnly || !editable) return;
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
    const hit = hitTest(layerIds, layers, p) ?? hitFrameTitle(layerIds, layers, p); // titles sit above the box
    if (hit) onDoubleClick(hit);
  };

  // Text/notes edit `value`; frames edit their `title`; shapes their `text` label.
  const onTextChange = useCallback(
    (id: string, text: string) => {
      const layer = layers.get(id);
      updateLayer(doc, id, layer?.type === LayerType.Frame ? { title: text } : isShaped(layer) ? { text } : { value: text });
    },
    [doc, layers],
  );

  // ==== properties panel (ADR-023) =========================================
  /** What the panel edits: the selection, or a preview of the active tool's defaults. */
  const toolSample = useMemo((): { title: string; layer: Layer } | null => {
    const box = { x: 0, y: 0, width: 120, height: 120 };
    if (canvasState.mode === CanvasMode.Pencil) return { title: "Pen", layer: { type: LayerType.Path, ...box, fill: pen.fill, size: pen.size, points: [] } };
    if (canvasState.mode === CanvasMode.Connecting)
      return { title: "Connector", layer: { type: LayerType.Connector, from_id: "", to_id: "", fill: connectorColor } };
    if (canvasState.mode !== CanvasMode.Inserting || canvasState.layerType === LayerType.Frame) return null;
    const layer = withStyle(newLayer(canvasState.layerType, { x: 0, y: 0 }, fill, canvasState.shapeKind ?? ShapeKind.Triangle), shapeStyle);
    const names: Record<string, string> = { rectangle: "Rectangle", ellipse: "Ellipse", text: "Text", note: "Sticky note" };
    const name = layer.type === LayerType.Shape ? layer.kind.charAt(0).toUpperCase() + layer.kind.slice(1) : names[layer.type];
    return { title: `${name} (new)`, layer };
  }, [canvasState, connectorColor, fill, pen, shapeStyle]);

  const selectedLayers = useMemo(() => selection.map((id) => layers.get(id)).filter((l): l is Layer => !!l), [selection, layers]);

  const onPropertyChange = useCallback(
    (patch: PropertyPatch) => {
      const { fill: newFill, ...style } = patch;
      if (selectedLayers.length === 0) {
        // Tool defaults: the next layer this tool creates gets them.
        if (canvasState.mode === CanvasMode.Pencil) setPen((p) => ({ fill: newFill ?? p.fill, size: style.size ?? p.size }));
        else if (canvasState.mode === CanvasMode.Connecting) setConnectorColor((c) => newFill ?? c);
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

  const setCollapsed = useCallback((collapsed: boolean) => {
    setPropsCollapsed(collapsed);
    try {
      localStorage.setItem("boardy.properties.collapsed", collapsed ? "1" : "0");
    } catch {
      // private mode / blocked storage: the panel just won't remember
    }
  }, []);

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
      <Participants peers={peers} me={me ? { id: me.id, name: me.full_name, color: myColor } : null} />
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
              ? {
                  onFront: () => discrete(() => reorderLayers(doc, selection, "front")),
                  onBack: () => discrete(() => reorderLayers(doc, selection, "back")),
                  onDelete: removeSelection,
                }
              : undefined
          }
          collapsed={propsCollapsed}
          onCollapsedChange={setCollapsed}
          right={panelOpen ? 336 : 8}
        />
      )}
      <ConnectionBanner status={status} synced={synced} readOnly={readOnly} />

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
              bounds={selectionBounds}
              zoom={camera.zoom}
              showHandles={singleBox && !readOnly}
              onResizeStart={onResizeStart}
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
              stroke={CONNECTOR_COLOR}
              strokeWidth={2 / camera.zoom}
              strokeDasharray={`${6 / camera.zoom} ${4 / camera.zoom}`}
            />
          )}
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
            setCamera((c) => ({ ...c, x: window.innerWidth / 2 - p.x * c.zoom, y: window.innerHeight / 2 - p.y * c.zoom }));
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
