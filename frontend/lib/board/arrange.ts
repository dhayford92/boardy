/**
 * Arrangement operations (ADR-024): clipboard payloads + paste, groups, lock, align/distribute,
 * rotation. Every write is one transaction tagged LOCAL_ORIGIN (per-user undo).
 */
import * as Y from "yjs";
import { LayerType, canRotate, isBox, type Layer, type XYWH } from "@/types/canvas";
import { boundsOf, frameContents, rotatedBounds } from "./geometry";
import { LOCAL_ORIGIN, layerOrder, layersMap } from "./store";

const MAX_LAYERS = 5000;
export const CLIPBOARD_MIME = "application/x-boardy+json";

/** What goes on the clipboard: layers in z-order, with their ids (for connectors/groups). */
export interface ClipboardData {
  boardy: 1;
  board_id: string;
  layers: [string, Layer][];
}

/** The ids an operation really applies to: the ids, whole groups, layers inside selected frames,
 * and connectors whose two ends are both included. */
export function expandSelection(ids: string[], order: string[], layers: Map<string, Layer>): string[] {
  const set = new Set(ids);
  const groups = new Set(ids.map((id) => layers.get(id)?.group_id).filter(Boolean));
  for (const id of order) {
    const l = layers.get(id);
    if (l?.group_id && groups.has(l.group_id)) set.add(id);
  }
  for (const id of [...set]) {
    const l = layers.get(id);
    if (l?.type === LayerType.Frame) frameContents(l, id, order, layers).forEach((c) => set.add(c));
  }
  return order.filter((id) => {
    if (set.has(id)) return true;
    const l = layers.get(id);
    return l?.type === LayerType.Connector && set.has(l.from_id) && set.has(l.to_id);
  });
}

/** Members of the clicked layer's group (or just itself). */
export function withGroup(id: string, order: string[], layers: Map<string, Layer>): string[] {
  const g = layers.get(id)?.group_id;
  return g ? order.filter((x) => layers.get(x)?.group_id === g) : [id];
}

export function copyPayload(boardId: string, ids: string[], order: string[], layers: Map<string, Layer>): ClipboardData {
  const picked = expandSelection(ids, order, layers);
  return { boardy: 1, board_id: boardId, layers: picked.map((id) => [id, layers.get(id)!] as [string, Layer]) };
}

export function parseClipboard(text: string | null | undefined): ClipboardData | null {
  if (!text) return null;
  try {
    const data = JSON.parse(text);
    return data?.boardy === 1 && Array.isArray(data.layers) ? (data as ClipboardData) : null;
  } catch {
    return null;
  }
}

export function payloadBounds(data: ClipboardData): XYWH | null {
  return boundsOf(data.layers.map(([, l]) => l).filter(isBox).map(rotatedBounds));
}

/** Insert copies of `data` shifted by (dx, dy). `assets` maps image asset ids to copies made for
 * this board (pasting from another board); unmapped images keep their id. Returns new ids. */
export function pasteLayers(doc: Y.Doc, data: ClipboardData, dx: number, dy: number, assets: Record<string, string> = {}): string[] {
  const ymap = layersMap(doc);
  const order = layerOrder(doc);
  if (ymap.size + data.layers.length > MAX_LAYERS) return [];
  const ids = new Map(data.layers.map(([old]) => [old, crypto.randomUUID()]));
  const groups = new Map<string, string>();
  const created: string[] = [];
  doc.transact(() => {
    for (const [old, layer] of data.layers) {
      const copy: Record<string, unknown> = { ...layer };
      delete copy.locked; // a pasted copy is meant to be moved into place
      if (layer.type === LayerType.Connector) {
        const from = ids.get(layer.from_id);
        const to = ids.get(layer.to_id);
        if (!from || !to) continue;
        copy.from_id = from;
        copy.to_id = to;
      } else {
        copy.x = layer.x + dx;
        copy.y = layer.y + dy;
        if (layer.type === LayerType.Image && assets[layer.asset_id]) copy.asset_id = assets[layer.asset_id];
      }
      if (layer.group_id) {
        if (!groups.has(layer.group_id)) groups.set(layer.group_id, crypto.randomUUID());
        copy.group_id = groups.get(layer.group_id);
      }
      const y = new Y.Map<unknown>();
      Object.entries(copy).forEach(([k, v]) => y.set(k, v));
      const id = ids.get(old)!;
      ymap.set(id, y);
      if (layer.type === LayerType.Frame) order.insert(0, [id]);
      else order.push([id]);
      created.push(id);
    }
  }, LOCAL_ORIGIN);
  return created;
}

// ==== lock + group ===========================================================

function setField(doc: Y.Doc, ids: string[], key: string, value: unknown) {
  const ymap = layersMap(doc);
  doc.transact(() => {
    for (const id of ids) {
      const y = ymap.get(id);
      if (!y) continue;
      if (value === undefined) y.delete(key);
      else y.set(key, value);
    }
  }, LOCAL_ORIGIN);
}

export const setLocked = (doc: Y.Doc, ids: string[], locked: boolean) => setField(doc, ids, "locked", locked ? true : undefined);
export const groupLayers = (doc: Y.Doc, ids: string[]) => setField(doc, ids, "group_id", crypto.randomUUID());
export const ungroupLayers = (doc: Y.Doc, ids: string[]) => setField(doc, ids, "group_id", undefined);

// ==== align + distribute ======================================================

export type Alignment = "left" | "hcenter" | "right" | "top" | "vmiddle" | "bottom";

/** Movable units: each group as one, every other box layer on its own (locked ones excluded). */
function units(ids: string[], layers: Map<string, Layer>): { ids: string[]; bounds: XYWH }[] {
  const byKey = new Map<string, string[]>();
  for (const id of ids) {
    const l = layers.get(id);
    if (!isBox(l) || l.locked) continue;
    const key = l.group_id ?? id;
    byKey.set(key, [...(byKey.get(key) ?? []), id]);
  }
  return [...byKey.values()].map((members) => ({
    ids: members,
    bounds: boundsOf(members.map((m) => rotatedBounds(layers.get(m) as Parameters<typeof rotatedBounds>[0])))!,
  }));
}

function moveUnits(doc: Y.Doc, moves: { ids: string[]; dx: number; dy: number }[]) {
  const ymap = layersMap(doc);
  doc.transact(() => {
    for (const { ids, dx, dy } of moves) {
      if (!dx && !dy) continue;
      for (const id of ids) {
        const y = ymap.get(id);
        if (!y) continue;
        y.set("x", (y.get("x") as number) + dx);
        y.set("y", (y.get("y") as number) + dy);
      }
    }
  }, LOCAL_ORIGIN);
}

export function alignLayers(doc: Y.Doc, ids: string[], layers: Map<string, Layer>, how: Alignment) {
  const list = units(ids, layers);
  if (list.length < 2) return;
  const all = boundsOf(list.map((u) => u.bounds))!;
  moveUnits(
    doc,
    list.map(({ ids: m, bounds: b }) => ({
      ids: m,
      dx: how === "left" ? all.x - b.x : how === "right" ? all.x + all.width - (b.x + b.width) : how === "hcenter" ? all.x + all.width / 2 - (b.x + b.width / 2) : 0,
      dy: how === "top" ? all.y - b.y : how === "bottom" ? all.y + all.height - (b.y + b.height) : how === "vmiddle" ? all.y + all.height / 2 - (b.y + b.height / 2) : 0,
    })),
  );
}

/** Equal gaps between units along an axis, keeping the first and last where they are. */
export function distributeLayers(doc: Y.Doc, ids: string[], layers: Map<string, Layer>, axis: "h" | "v") {
  const list = units(ids, layers);
  if (list.length < 3) return;
  const pos = (b: XYWH) => (axis === "h" ? b.x : b.y);
  const size = (b: XYWH) => (axis === "h" ? b.width : b.height);
  list.sort((a, b) => pos(a.bounds) - pos(b.bounds));
  const first = list[0].bounds;
  const last = list[list.length - 1].bounds;
  const span = pos(last) + size(last) - pos(first);
  const gap = (span - list.reduce((sum, u) => sum + size(u.bounds), 0)) / (list.length - 1);
  let cursor = pos(first);
  moveUnits(
    doc,
    list.map(({ ids: m, bounds: b }) => {
      const delta = cursor - pos(b);
      cursor += size(b) + gap;
      return { ids: m, dx: axis === "h" ? delta : 0, dy: axis === "v" ? delta : 0 };
    }),
  );
}

// ==== rotation ================================================================

/** Set (absolute) or add (relative) rotation in degrees, normalised to [0, 360). */
export function rotateLayers(doc: Y.Doc, ids: string[], layers: Map<string, Layer>, degrees: number, relative = false) {
  const ymap = layersMap(doc);
  doc.transact(() => {
    for (const id of ids) {
      const l = layers.get(id);
      const y = ymap.get(id);
      if (!canRotate(l) || l.locked || !y) continue;
      const next = (((relative ? (l.rotation ?? 0) + degrees : degrees) % 360) + 360) % 360;
      if (Math.abs(next) < 0.01) y.delete("rotation");
      else y.set("rotation", Math.round(next * 10) / 10);
    }
  }, LOCAL_ORIGIN);
}
