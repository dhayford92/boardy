/**
 * All writes to the board doc go through here, each in one transaction tagged LOCAL_ORIGIN
 * (so Y.UndoManager tracks only *our* edits: per-user undo).
 */
import * as Y from "yjs";
import { LayerType, type InsertableLayer, type Layer, type Point, type XYWH } from "@/types/canvas";
import { LOCAL_ORIGIN, layerOrder, layersMap } from "./store";

const MAX_LAYERS = 5000; // keep the SVG renderer usable (docs section 13)

function toYMap(layer: Layer): Y.Map<unknown> {
  const map = new Y.Map<unknown>();
  Object.entries(layer).forEach(([k, v]) => map.set(k, v));
  return map;
}

export function insertLayer(doc: Y.Doc, layer: Layer): string | null {
  const layers = layersMap(doc);
  if (layers.size >= MAX_LAYERS) return null;
  const id = crypto.randomUUID();
  doc.transact(() => {
    layers.set(id, toYMap(layer));
    layerOrder(doc).push([id]);
  }, LOCAL_ORIGIN);
  return id;
}

export function newLayer(type: InsertableLayer, at: Point, fill: string): Layer {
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
      if (!layer) continue;
      layer.set("x", (layer.get("x") as number) + dx);
      layer.set("y", (layer.get("y") as number) + dy);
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
  doc.transact(() => {
    // delete from the end so indices stay valid
    for (let i = order.length - 1; i >= 0; i--) if (remove.has(order.get(i))) order.delete(i, 1);
    ids.forEach((id) => layers.delete(id));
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
export function pathFromPoints(points: number[][], fill: string): Layer | null {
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
  };
}
