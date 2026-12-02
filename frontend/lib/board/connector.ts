/**
 * Connector geometry (ADR-015, styles ADR-026). A connector has no geometry of its own: it is
 * drawn between the current (unrotated) boxes of its two layers. Shared by the canvas, the
 * export/thumbnail renderer, selection bounds and hit testing.
 */
import type { ConnectorCap, ConnectorLayer, ConnectorRoute, Point, StrokeDash, XYWH } from "@/types/canvas";

export const DEFAULT_CONNECTOR_WIDTH = 2;

/** Dash pattern for a border or connector line, scaled to its width (both default to 2 px). */
export function dashArray(layer: { stroke_width?: number; stroke_dash?: StrokeDash }): string | undefined {
  const w = layer.stroke_width ?? DEFAULT_CONNECTOR_WIDTH;
  if (layer.stroke_dash === "dashed") return `${w * 4} ${w * 2.5}`;
  if (layer.stroke_dash === "dotted") return `${w} ${w * 1.8}`;
  return undefined;
}
export const LABEL_HEIGHT = 24;
export const LABEL_FONT_SIZE = 13;
export const LABEL_MAX_LENGTH = 80;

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

/** Arrowhead / dot size in canvas px for a line width (14 at the default 2 px, as before M5c). */
export const capSize = (width: number) => 10 + width * 2;

export interface ConnectorGeometry {
  d: string; // SVG path
  poly: Point[]; // the line as a polyline (curves sampled), for hit tests and bounds
  mid: Point; // label position
  width: number;
  dash?: string;
  startCap: ConnectorCap;
  endCap: ConnectorCap;
}

export const routeOf = (l: ConnectorLayer): ConnectorRoute => l.route ?? "straight";
export const startCapOf = (l: ConnectorLayer): ConnectorCap => l.start_cap ?? "none";
export const endCapOf = (l: ConnectorLayer): ConnectorCap => l.end_cap ?? "arrow";

const center = (b: XYWH): Point => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });
const unit = (dx: number, dy: number): Point => {
  const len = Math.hypot(dx, dy) || 1;
  return { x: dx / len, y: dy / len };
};

/**
 * End points + directions. Straight lines go centre to centre, clipped at the box edges.
 * Elbows and curves leave from the middle of the facing sides, along the axis with the larger
 * gap between the boxes; overlapping boxes fall back to a straight line.
 */
function anchors(from: XYWH, to: XYWH, route: ConnectorRoute): { s: Point; e: Point; sDir: Point; eDir: Point; axis: "h" | "v" | null } {
  const gapX = Math.max(to.x - (from.x + from.width), from.x - (to.x + to.width));
  const gapY = Math.max(to.y - (from.y + from.height), from.y - (to.y + to.height));
  if (route === "straight" || (gapX < 0 && gapY < 0)) {
    const { x1, y1, x2, y2 } = connectorEnds(from, to);
    const dir = unit(x2 - x1, y2 - y1);
    return { s: { x: x1, y: y1 }, e: { x: x2, y: y2 }, sDir: dir, eDir: dir, axis: null };
  }
  const a = center(from);
  const b = center(to);
  if (gapX >= gapY) {
    const right = b.x >= a.x ? 1 : -1;
    const s = { x: right > 0 ? from.x + from.width : from.x, y: a.y };
    const e = { x: right > 0 ? to.x : to.x + to.width, y: b.y };
    return { s, e, sDir: { x: right, y: 0 }, eDir: { x: right, y: 0 }, axis: "h" };
  }
  const down = b.y >= a.y ? 1 : -1;
  const s = { x: a.x, y: down > 0 ? from.y + from.height : from.y };
  const e = { x: b.x, y: down > 0 ? to.y : to.y + to.height };
  return { s, e, sDir: { x: 0, y: down }, eDir: { x: 0, y: down }, axis: "v" };
}

/** How far a cap pulls the line back from its end point, so a thick line doesn't poke through
 * the arrow's tip (the arrow marker then reaches the end point exactly). */
const inset = (cap: ConnectorCap, width: number) => (cap === "arrow" ? capSize(width) * 0.8 : 0);

export function connectorGeometry(layer: ConnectorLayer, from: XYWH, to: XYWH): ConnectorGeometry {
  const route = routeOf(layer);
  const width = layer.stroke_width ?? DEFAULT_CONNECTOR_WIDTH;
  const startCap = startCapOf(layer);
  const endCap = endCapOf(layer);
  const { s: s0, e: e0, sDir, eDir, axis } = anchors(from, to, route);
  // Pull back for arrowheads, unless the line is too short to have room.
  const length = Math.hypot(e0.x - s0.x, e0.y - s0.y);
  const pullS = inset(startCap, width);
  const pullE = inset(endCap, width);
  const room = pullS + pullE < length;
  const s = room ? { x: s0.x + sDir.x * pullS, y: s0.y + sDir.y * pullS } : s0;
  const e = room ? { x: e0.x - eDir.x * pullE, y: e0.y - eDir.y * pullE } : e0;

  let d: string;
  let poly: Point[];
  let mid: Point;
  if (axis === null) {
    d = `M ${s.x} ${s.y} L ${e.x} ${e.y}`;
    poly = [s, e];
    mid = { x: (s0.x + e0.x) / 2, y: (s0.y + e0.y) / 2 };
  } else if (route === "elbow") {
    if (axis === "h") {
      const mx = (s0.x + e0.x) / 2;
      poly = [s, { x: mx, y: s.y }, { x: mx, y: e.y }, e];
      mid = { x: mx, y: (s.y + e.y) / 2 };
    } else {
      const my = (s0.y + e0.y) / 2;
      poly = [s, { x: s.x, y: my }, { x: e.x, y: my }, e];
      mid = { x: (s.x + e.x) / 2, y: my };
    }
    d = `M ${poly.map((p) => `${p.x} ${p.y}`).join(" L ")}`;
  } else {
    // Curved: a cubic leaving and entering along the chosen axis.
    const k = Math.max(30, (axis === "h" ? Math.abs(e.x - s.x) : Math.abs(e.y - s.y)) / 2);
    const c1 = { x: s.x + sDir.x * k, y: s.y + sDir.y * k };
    const c2 = { x: e.x - eDir.x * k, y: e.y - eDir.y * k };
    d = `M ${s.x} ${s.y} C ${c1.x} ${c1.y} ${c2.x} ${c2.y} ${e.x} ${e.y}`;
    const at = (t: number): Point => {
      const u = 1 - t;
      return {
        x: u * u * u * s.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * e.x,
        y: u * u * u * s.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * e.y,
      };
    };
    poly = Array.from({ length: 21 }, (_, i) => at(i / 20));
    mid = at(0.5);
  }
  // Bounds and hit tests use the full line, end points included.
  poly = [s0, ...poly, e0];
  return { d, poly, mid, width, dash: dashArray(layer), startCap, endCap };
}

/** Marker for a cap, in canvas units. Arrows are drawn from x=1 (where the pulled-back line
 * ends) to the tip at x=9, i.e. 0.8 × size, matching `inset`. Dots are centred on the end. */
export function capMarker(cap: ConnectorCap, width: number): { size: number; refX: number; path: string } | null {
  if (cap === "none") return null;
  const size = capSize(width);
  return cap === "arrow" ? { size, refX: 1, path: "M 1 1 L 9 5 L 1 9 z" } : { size: size * 0.7, refX: 5, path: "M 5 1 A 4 4 0 1 1 5 9 A 4 4 0 1 1 5 1 z" };
}

/** Approximate label box (the canvas measures real text; this is for hit tests and bounds). */
export function labelBox(label: string, mid: Point): XYWH {
  const w = Math.min(400, label.length * LABEL_FONT_SIZE * 0.6 + 16);
  return { x: mid.x - w / 2, y: mid.y - LABEL_HEIGHT / 2, width: w, height: LABEL_HEIGHT };
}

/** Bounds of the drawn connector: the line plus its label. */
export function connectorBounds(layer: ConnectorLayer, g: ConnectorGeometry): XYWH {
  const pts = [...g.poly];
  if (layer.label) {
    const b = labelBox(layer.label, g.mid);
    pts.push({ x: b.x, y: b.y }, { x: b.x + b.width, y: b.y + b.height });
  }
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Is `p` on the line (within `tolerance`) or on its label? */
export function hitsConnector(layer: ConnectorLayer, g: ConnectorGeometry, p: Point, tolerance: number): boolean {
  if (layer.label) {
    const b = labelBox(layer.label, g.mid);
    if (p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height) return true;
  }
  const reach = tolerance + g.width / 2;
  for (let i = 1; i < g.poly.length; i++) if (distToSegment(p, g.poly[i - 1], g.poly[i]) <= reach) return true;
  return false;
}
