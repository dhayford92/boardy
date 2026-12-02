/** Find on board (M5d, ADR-027): which layers' text contains a query. */
import { selectionBounds } from "@/lib/board/geometry";
import { textOf } from "@/lib/board/shapes";
import { LayerType, type Layer } from "@/types/canvas";

/** Every searchable string on a layer: notes/text/shape labels, frame titles, connector labels. */
export function searchableText(layer: Layer): string {
  if (layer.type === LayerType.Frame) return layer.title;
  if (layer.type === LayerType.Connector) return layer.label ?? "";
  return textOf(layer);
}

/** Matching layer ids (case-insensitive), in reading order: top to bottom, then left to right. */
export function findLayers(order: string[], layers: Map<string, Layer>, query: string): string[] {
  const q = query.trim().toLocaleLowerCase();
  if (!q) return [];
  const hits: { id: string; x: number; y: number }[] = [];
  for (const id of order) {
    const l = layers.get(id);
    if (!l || !searchableText(l).toLocaleLowerCase().includes(q)) continue;
    const b = selectionBounds([id], layers);
    if (b) hits.push({ id, x: b.x, y: b.y });
  }
  // Items whose tops are within 40 px of a row's first item share that row and read left to
  // right, so notes side by side aren't split by a few pixels of misalignment.
  hits.sort((a, b) => a.y - b.y);
  const rows: (typeof hits)[] = [];
  for (const h of hits) {
    const row = rows.at(-1);
    if (row && h.y - row[0].y <= 40) row.push(h);
    else rows.push([h]);
  }
  return rows.flatMap((row) => row.sort((a, b) => a.x - b.x)).map((h) => h.id);
}
