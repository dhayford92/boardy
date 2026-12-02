/**
 * All writes to the board doc go through here, each in one transaction tagged LOCAL_ORIGIN
 * (so Y.UndoManager tracks only *our* edits: per-user undo).
 */
import * as Y from "yjs";
import {
  LayerType,
  ShapeKind,
  hasText,
  isShaped,
  type BoxLayer,
  type ConnectorStyle,
  type InsertableLayer,
  type Layer,
  type Point,
  type ShapeStyle,
  type TextStyle,
  type XYWH,
} from "@/types/canvas";
import { LOCAL_ORIGIN, layerOrder, layersMap } from "./store";
import { COLLAB_TEXT_KEYS } from "./text";

const MAX_LAYERS = 5000; // keep the SVG renderer usable (docs section 13)

/** A layer as a Y.Map. Text on notes, text layers and shapes starts as Y.Text (ADR-028). */
function toYMap(layer: Layer): Y.Map<unknown> {
  const map = new Y.Map<unknown>();
  const collab = layer.type === LayerType.Text || layer.type === LayerType.Note || isShaped(layer);
  Object.entries(layer).forEach(([k, v]) => map.set(k, collab && COLLAB_TEXT_KEYS.has(k) && typeof v === "string" ? new Y.Text(v) : v));
  return map;
}

export function insertLayer(doc: Y.Doc, layer: Layer): string | null {
  const layers = layersMap(doc);
  if (layers.size >= MAX_LAYERS) return null;
  const id = crypto.randomUUID();
  doc.transact(() => {
    layers.set(id, toYMap(layer));
    if (layer.type === LayerType.Frame) layerOrder(doc).insert(0, [id]); // frames sit behind content
    else layerOrder(doc).push([id]);
  }, LOCAL_ORIGIN);
  return id;
}

/** Arrow from one layer to another (endpoints are layer ids; geometry is derived), with the
 * connector tool's style. */
export function insertConnector(doc: Y.Doc, fromId: string, toId: string, fill: string, style: StylePatch = {}): string | null {
  if (fromId === toId) return null;
  return insertLayer(doc, withStyle({ type: LayerType.Connector, from_id: fromId, to_id: toId, fill }, style));
}

/** Image layer for a verified asset, centred on `at`, scaled to fit within `maxSide`. */
export function imageLayer(assetId: string, at: Point, width: number, height: number, maxSide = 400): Layer {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  const w = Math.round(width * scale);
  const h = Math.round(height * scale);
  return { type: LayerType.Image, asset_id: assetId, x: at.x - w / 2, y: at.y - h / 2, width: w, height: h, fill: "#ffffff" };
}

export function newLayer(type: InsertableLayer, at: Point, fill: string, kind: ShapeKind = ShapeKind.Triangle): BoxLayer {
  if (type === LayerType.Frame) return { type, x: at.x, y: at.y, width: 480, height: 320, fill: "#ffffff", title: "Frame" };
  if (type === LayerType.Shape) {
    const wide = kind === ShapeKind.Arrow || kind === ShapeKind.Parallelogram || kind === ShapeKind.Speech;
    return { type, kind, x: at.x, y: at.y, width: wide ? 160 : 120, height: 120, fill };
  }
  const size =
    type === LayerType.Text ? { width: 160, height: 48 } : type === LayerType.Note ? { width: 160, height: 160 } : { width: 120, height: 120 };
  const base = { x: at.x, y: at.y, ...size, fill };
  if (type === LayerType.Text || type === LayerType.Note) return { ...base, type, value: "" };
  return { ...base, type };
}

export function updateLayer(doc: Y.Doc, id: string, patch: Partial<Layer>) {
  const layer = layersMap(doc).get(id);
  if (!layer) return;
  doc.transact(() => Object.entries(patch).forEach(([k, v]) => layer.set(k, v)), LOCAL_ORIGIN);
}

export function translateLayers(doc: Y.Doc, ids: string[], dx: number, dy: number) {
  const layers = layersMap(doc);
  doc.transact(() => {
    for (const id of ids) {
      const layer = layers.get(id);
      if (!layer || layer.get("type") === LayerType.Connector || layer.get("locked")) continue; // connectors follow their endpoints
      layer.set("x", (layer.get("x") as number) + dx);
      layer.set("y", (layer.get("y") as number) + dy);
    }
  }, LOCAL_ORIGIN);
}

/** Style fields and who takes them: shape fields on shapes, text fields on anything with text,
 * `radius` on rectangles, line fields on connectors (width and dash are shared with borders).
 * Fields set to `undefined` are removed (back to the default). */
export type StylePatch = Partial<ShapeStyle & TextStyle & ConnectorStyle & { radius: number; size: number }>;
const SHAPE_FIELDS = new Set(["stroke", "stroke_width", "stroke_dash", "fill_opacity"]);
const TEXT_FIELDS = new Set(["font_size", "bold", "italic", "align", "text_color"]);
const CONNECTOR_FIELDS = new Set(["stroke_width", "stroke_dash", "route", "start_cap", "end_cap"]);

/** Whether a style field means anything on this layer. */
export function styleApplies(key: string, layer: Layer): boolean {
  return (
    (SHAPE_FIELDS.has(key) && isShaped(layer)) ||
    (TEXT_FIELDS.has(key) && hasText(layer)) ||
    (CONNECTOR_FIELDS.has(key) && layer.type === LayerType.Connector) ||
    (key === "radius" && layer.type === LayerType.Rectangle) ||
    (key === "size" && layer.type === LayerType.Path)
  );
}

/** A new layer with the tool's default style fields that apply to it. */
export function withStyle<T extends Layer>(layer: T, patch: StylePatch): T {
  const out: Record<string, unknown> = { ...layer };
  for (const [key, value] of Object.entries(patch)) if (value !== undefined && styleApplies(key, layer)) out[key] = value;
  return out as T;
}

export function setStyle(doc: Y.Doc, ids: string[], patch: StylePatch, layers: Map<string, Layer>) {
  const ymap = layersMap(doc);
  doc.transact(() => {
    for (const id of ids) {
      const layer = layers.get(id);
      const y = ymap.get(id);
      if (!layer || !y) continue;
      for (const [key, value] of Object.entries(patch)) {
        if (!styleApplies(key, layer)) continue;
        if (value === undefined) y.delete(key);
        else y.set(key, value);
      }
    }
  }, LOCAL_ORIGIN);
}

export function setFill(doc: Y.Doc, ids: string[], fill: string) {
  const layers = layersMap(doc);
  doc.transact(() => ids.forEach((id) => layers.get(id)?.set("fill", fill)), LOCAL_ORIGIN);
}

export function deleteLayers(doc: Y.Doc, ids: string[]) {
  const layers = layersMap(doc);
  const order = layerOrder(doc);
  const remove = new Set(ids);
  // Connectors attached to a deleted layer would point at nothing: delete them too.
  layers.forEach((layer, id) => {
    if (layer.get("type") === LayerType.Connector && (remove.has(layer.get("from_id") as string) || remove.has(layer.get("to_id") as string))) {
      remove.add(id);
    }
  });
  doc.transact(() => {
    // delete from the end so indices stay valid
    for (let i = order.length - 1; i >= 0; i--) if (remove.has(order.get(i))) order.delete(i, 1);
    remove.forEach((id) => layers.delete(id));
  }, LOCAL_ORIGIN);
}

/** Move the given layers to the front or back, keeping their relative order. */
export function reorderLayers(doc: Y.Doc, ids: string[], to: "front" | "back") {
  const order = layerOrder(doc);
  const moving = new Set(ids);
  doc.transact(() => {
    const current = order.toArray();
    const picked = current.filter((id) => moving.has(id));
    if (picked.length === 0) return;
    const rest = current.filter((id) => !moving.has(id));
    order.delete(0, order.length);
    order.insert(0, to === "front" ? [...rest, ...picked] : [...picked, ...rest]);
  }, LOCAL_ORIGIN);
}

/** Bounding box of a pencil stroke → a path layer with points relative to its origin. */
export function pathFromPoints(points: number[][], fill: string, size = 12): BoxLayer | null {
  if (points.length < 2) return null;
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  const bounds: XYWH = { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
  return {
    type: LayerType.Path,
    ...bounds,
    fill,
    points: points.map(([px, py, pressure]) => [px - x, py - y, pressure ?? 0.5]),
    ...(size !== 12 ? { size } : {}),
  };
}
