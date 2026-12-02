/**
 * Snapping (M5c, ADR-025): smart guides to other layers' edges and centres, then the grid.
 * Guides win over the grid; holding Ctrl/Cmd while dragging turns both off (the canvas decides).
 */
import { rotatedBounds } from "@/lib/board/geometry";
import { isBox, type Layer, type Point, type XYWH } from "@/types/canvas";

export const GRID_SIZE = 20;
/** Snap distance in screen px (divided by zoom for canvas space). */
export const SNAP_DISTANCE = 6;

export const snapValue = (v: number, step = GRID_SIZE) => Math.round(v / step) * step;

/** A line other layers offer: at `v` on one axis, spanning lo..hi on the other. */
interface AxisTarget {
  v: number;
  lo: number;
  hi: number;
}
export interface SnapTargets {
  x: AxisTarget[];
  y: AxisTarget[];
}
/** A guide to draw: vertical line x = at (axis "x") or horizontal line y = at, from..to. */
export interface Guide {
  axis: "x" | "y";
  at: number;
  from: number;
  to: number;
}

/** Edges and centres of the box layers in `view` that aren't moving. Built once per gesture. */
export function snapTargets(order: string[], layers: Map<string, Layer>, exclude: Set<string>, view: XYWH): SnapTargets {
  const x: AxisTarget[] = [];
  const y: AxisTarget[] = [];
  for (const id of order) {
    const l = layers.get(id);
    if (!isBox(l) || exclude.has(id)) continue;
    const b = rotatedBounds(l);
    if (b.x > view.x + view.width || b.x + b.width < view.x || b.y > view.y + view.height || b.y + b.height < view.y) continue;
    for (const v of [b.x, b.x + b.width / 2, b.x + b.width]) x.push({ v, lo: b.y, hi: b.y + b.height });
    for (const v of [b.y, b.y + b.height / 2, b.y + b.height]) y.push({ v, lo: b.x, hi: b.x + b.width });
  }
  return { x, y };
}

/**
 * Snap one axis. `values` are the moving edges/centre (the first one goes to the grid when no
 * guide is near); `span` is the moving thing's extent on the other axis, for drawing the guide.
 */
function snapAxis(
  axis: "x" | "y",
  values: number[],
  span: [number, number],
  targets: AxisTarget[],
  threshold: number,
  grid: number | null,
): { delta: number; guides: Guide[] } {
  let best: number | null = null;
  for (const v of values)
    for (const t of targets) {
      const d = t.v - v;
      if (Math.abs(d) <= threshold && (best === null || Math.abs(d) < Math.abs(best))) best = d;
    }
  if (best === null) return { delta: grid ? snapValue(values[0], grid) - values[0] : 0, guides: [] };
  // One guide per matched line, stretched over everything that lines up on it.
  const guides = new Map<number, Guide>();
  for (const v of values) {
    const at = v + best;
    for (const t of targets) {
      if (Math.abs(t.v - at) > 0.01) continue;
      const g = guides.get(t.v) ?? { axis, at: t.v, from: span[0], to: span[1] };
      g.from = Math.min(g.from, t.lo);
      g.to = Math.max(g.to, t.hi);
      guides.set(t.v, g);
    }
  }
  return { delta: best, guides: [...guides.values()] };
}

/** Offset that snaps a moving box (edges + centre), and the guides to show. */
export function snapBox(box: XYWH, targets: SnapTargets, threshold: number, grid: number | null) {
  const sx = snapAxis("x", [box.x, box.x + box.width / 2, box.x + box.width], [box.y, box.y + box.height], targets.x, threshold, grid);
  const sy = snapAxis("y", [box.y, box.y + box.height / 2, box.y + box.height], [box.x, box.x + box.width], targets.y, threshold, grid);
  return { dx: sx.delta, dy: sy.delta, guides: [...sx.guides, ...sy.guides] };
}

/** Snapped position for a single point (a resize handle), and the guides to show. */
export function snapPoint(p: Point, targets: SnapTargets, threshold: number, grid: number | null) {
  const sx = snapAxis("x", [p.x], [p.y, p.y], targets.x, threshold, grid);
  const sy = snapAxis("y", [p.y], [p.x, p.x], targets.y, threshold, grid);
  return { point: { x: p.x + sx.delta, y: p.y + sy.delta }, guides: [...sx.guides, ...sy.guides] };
}
