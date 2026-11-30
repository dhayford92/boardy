import type { Camera, Layer, Point, XYWH } from "@/types/canvas";
import { Side } from "@/types/canvas";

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

export function boundsOf(layers: Layer[]): XYWH | null {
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
    return (
      l &&
      rect.x + rect.width > l.x &&
      rect.x < l.x + l.width &&
      rect.y + rect.height > l.y &&
      rect.y < l.y + l.height
    );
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
