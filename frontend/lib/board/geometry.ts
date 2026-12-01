import type { BoxLayer, Camera, Layer, Point, XYWH } from "@/types/canvas";
import { LayerType, Side, isBox } from "@/types/canvas";

export const PALETTE = ["#fbbf24", "#f87171", "#4ade80", "#60a5fa", "#c084fc", "#f472b6", "#1f2937", "#ffffff"];

export function pointerToCanvas(e: { clientX: number; clientY: number }, camera: Camera): Point {
  return { x: (e.clientX - camera.x) / camera.zoom, y: (e.clientY - camera.y) / camera.zoom };
}

/** New bounds when dragging `corner` of `initial` to `point` (handles flipping past the edge). */
export function resizeBounds(initial: XYWH, corner: Side, point: Point): XYWH {
  const result = { ...initial };
  if (corner & Side.Left) {
    result.x = Math.min(point.x, initial.x + initial.width);
    result.width = Math.abs(initial.x + initial.width - point.x);
  }
  if (corner & Side.Right) {
    result.x = Math.min(point.x, initial.x);
    result.width = Math.abs(point.x - initial.x);
  }
  if (corner & Side.Top) {
    result.y = Math.min(point.y, initial.y + initial.height);
    result.height = Math.abs(initial.y + initial.height - point.y);
  }
  if (corner & Side.Bottom) {
    result.y = Math.min(point.y, initial.y);
    result.height = Math.abs(point.y - initial.y);
  }
  return result;
}

export function boundsOf(layers: XYWH[]): XYWH | null {
  if (layers.length === 0) return null;
  const left = Math.min(...layers.map((l) => l.x));
  const top = Math.min(...layers.map((l) => l.y));
  const right = Math.max(...layers.map((l) => l.x + l.width));
  const bottom = Math.max(...layers.map((l) => l.y + l.height));
  return { x: left, y: top, width: right - left, height: bottom - top };
}

export function intersecting(order: string[], layers: Map<string, Layer>, a: Point, b: Point): string[] {
  const rect = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) };
  return order.filter((id) => {
    const l = layers.get(id);
    if (!isBox(l) || l.locked) return false; // locked layers are picked by clicking only
    const b = rotatedBounds(l);
    return rect.x + rect.width > b.x && rect.x < b.x + b.width && rect.y + rect.height > b.y && rect.y < b.y + b.height;
  });
}

/** perfect-freehand outline points → closed SVG path (quadratic smoothing). */
export function svgPathFromStroke(stroke: number[][]): string {
  if (!stroke.length) return "";
  const d = stroke.reduce(
    (acc: (string | number)[], [x0, y0], i, arr) => {
      const [x1, y1] = arr[(i + 1) % arr.length];
      acc.push(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2);
      return acc;
    },
    ["M", ...stroke[0], "Q"],
  );
  d.push("Z");
  return d.join(" ");
}

/** Readable text colour on a fill. */
export function contrastText(hex: string): string {
  const n = parseInt(hex.replace("#", ""), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return r * 0.299 + g * 0.587 + b * 0.114 > 160 ? "#111827" : "#f9fafb";
}

const CURSOR_COLORS = ["#dc2626", "#16a34a", "#2563eb", "#9333ea", "#db2777", "#ea580c", "#0891b2", "#4f46e5"];

/** Stable per-user colour for cursors and selection outlines. */
export function colorForUser(id: string): string {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return CURSOR_COLORS[h % CURSOR_COLORS.length];
}

const contains = (b: XYWH, p: Point) => p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height;

// ==== rotation (ADR-024): boxes are stored unrotated, rotated around their centre ==========

export const centerOf = (b: XYWH): Point => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });

export function rotatePoint(p: Point, c: Point, degrees: number): Point {
  if (!degrees) return p;
  const a = (degrees * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const dx = p.x - c.x;
  const dy = p.y - c.y;
  return { x: c.x + dx * cos - dy * sin, y: c.y + dx * sin + dy * cos };
}

export const rotationOf = (l: Layer | undefined): number => (isBox(l) ? (l.rotation ?? 0) : 0);

/** Axis-aligned bounds of a (possibly rotated) box layer. */
export function rotatedBounds(l: BoxLayer): XYWH {
  const r = l.rotation ?? 0;
  if (!r) return { x: l.x, y: l.y, width: l.width, height: l.height };
  const c = centerOf(l);
  const pts = [
    { x: l.x, y: l.y },
    { x: l.x + l.width, y: l.y },
    { x: l.x + l.width, y: l.y + l.height },
    { x: l.x, y: l.y + l.height },
  ].map((p) => rotatePoint(p, c, r));
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

/** Is `p` inside the layer's (rotated) box? */
export function containsLayer(l: BoxLayer, p: Point): boolean {
  return contains(l, rotatePoint(p, centerOf(l), -(l.rotation ?? 0)));
}

/** Resize a rotated box by dragging `corner` to `point` (canvas space), keeping the opposite
 * corner fixed on screen. Works in the box's own (unrotated) frame, then re-centres. */
export function resizeRotated(initial: XYWH, rotation: number, corner: Side, point: Point): XYWH {
  if (!rotation) return resizeBounds(initial, corner, point);
  const c0 = centerOf(initial);
  const local = resizeBounds(initial, corner, rotatePoint(point, c0, -rotation));
  const c1 = rotatePoint(centerOf(local), c0, rotation);
  return { x: c1.x - local.width / 2, y: c1.y - local.height / 2, width: local.width, height: local.height };
}

/** Topmost box layer under a point (connectors have no area to hit). */
export function hitTest(order: string[], layers: Map<string, Layer>, p: Point): string | undefined {
  for (let i = order.length - 1; i >= 0; i--) {
    const l = layers.get(order[i]);
    if (isBox(l) && containsLayer(l, p)) return order[i];
  }
  return undefined;
}

/** Where the centre-to-centre line between two boxes leaves each box (so arrows touch edges). */
export function connectorEnds(from: XYWH, to: XYWH): { x1: number; y1: number; x2: number; y2: number } {
  const c1 = { x: from.x + from.width / 2, y: from.y + from.height / 2 };
  const c2 = { x: to.x + to.width / 2, y: to.y + to.height / 2 };
  const edge = (b: XYWH, c: Point, dx: number, dy: number) => {
    const t = Math.min(
      dx ? b.width / 2 / Math.abs(dx) : Number.POSITIVE_INFINITY,
      dy ? b.height / 2 / Math.abs(dy) : Number.POSITIVE_INFINITY,
    );
    return Number.isFinite(t) ? { x: c.x + dx * t, y: c.y + dy * t } : c;
  };
  const dx = c2.x - c1.x;
  const dy = c2.y - c1.y;
  const a = edge(from, c1, dx, dy);
  const b = edge(to, c2, -dx, -dy);
  return { x1: a.x, y1: a.y, x2: b.x, y2: b.y };
}

/** Box layers fully inside a frame: they travel with it when it moves. */
export function frameContents(frame: BoxLayer, frameId: string, order: string[], layers: Map<string, Layer>): string[] {
  return order.filter((id) => {
    const l = layers.get(id);
    return (
      id !== frameId &&
      isBox(l) &&
      l.x >= frame.x &&
      l.y >= frame.y &&
      l.x + l.width <= frame.x + frame.width &&
      l.y + l.height <= frame.y + frame.height
    );
  });
}

/** Bounding box of a selection: boxes as-is, connectors via their current endpoints. */
export function selectionBounds(ids: string[], layers: Map<string, Layer>): XYWH | null {
  const boxes: XYWH[] = [];
  for (const id of ids) {
    const l = layers.get(id);
    if (isBox(l)) boxes.push(rotatedBounds(l));
    else if (l?.type === LayerType.Connector) {
      const from = layers.get(l.from_id);
      const to = layers.get(l.to_id);
      if (isBox(from) && isBox(to)) {
        const { x1, y1, x2, y2 } = connectorEnds(from, to);
        boxes.push({ x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) });
      }
    }
  }
  return boundsOf(boxes);
}

/** The frame whose title label (drawn just above its box) contains a point. */
export function hitFrameTitle(order: string[], layers: Map<string, Layer>, p: Point): string | undefined {
  for (let i = order.length - 1; i >= 0; i--) {
    const l = layers.get(order[i]);
    if (l?.type === LayerType.Frame && contains({ x: l.x, y: l.y - 26, width: l.width, height: 24 }, p)) return order[i];
  }
  return undefined;
}

/** Font size for text and sticky notes: scales with the box, capped. Shared with thumbnails. */
export function layerFontSize(width: number, height: number, isNote: boolean): number {
  return Math.min(96, height * (isNote ? 0.15 : 0.5), width * (isNote ? 0.15 : 0.5));
}
