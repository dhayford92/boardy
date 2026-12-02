/** Camera maths (M5c). The camera maps canvas → screen: screen = canvas * zoom + (x, y). */
import type { Camera, Point, XYWH } from "@/types/canvas";

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 4;
/** Zoom buttons and Ctrl+= / Ctrl+- step through these. */
const ZOOM_STEPS = [0.1, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];

export const clampZoom = (zoom: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));

/** Change zoom keeping the canvas point under the screen point `at` fixed. */
export function zoomAt(c: Camera, zoom: number, at: Point): Camera {
  const z = clampZoom(zoom);
  return { zoom: z, x: at.x - ((at.x - c.x) * z) / c.zoom, y: at.y - ((at.y - c.y) * z) / c.zoom };
}

/** The next zoom step above (dir 1) or below (dir -1) the current zoom. */
export function stepZoom(zoom: number, dir: 1 | -1): number {
  const eps = 0.001;
  const next = dir > 0 ? ZOOM_STEPS.find((s) => s > zoom + eps) : [...ZOOM_STEPS].reverse().find((s) => s < zoom - eps);
  return next ?? zoom;
}

/** The canvas-space rectangle visible on a screen of `size`. */
export function visibleRect(c: Camera, size: { width: number; height: number }): XYWH {
  return { x: -c.x / c.zoom, y: -c.y / c.zoom, width: size.width / c.zoom, height: size.height / c.zoom };
}

/** Camera that shows `bounds` centred with `padding` screen px around it, never above `maxZoom`. */
export function fitCamera(bounds: XYWH, size: { width: number; height: number }, padding = 96, maxZoom = 2): Camera {
  const w = Math.max(1, size.width - padding * 2);
  const h = Math.max(1, size.height - padding * 2);
  const zoom = clampZoom(Math.min(maxZoom, w / Math.max(bounds.width, 1), h / Math.max(bounds.height, 1)));
  return {
    zoom,
    x: size.width / 2 - (bounds.x + bounds.width / 2) * zoom,
    y: size.height / 2 - (bounds.y + bounds.height / 2) * zoom,
  };
}

/** Camera with canvas point `p` at the centre of the screen. */
export function centerOn(c: Camera, p: Point, size: { width: number; height: number }): Camera {
  return { ...c, x: size.width / 2 - p.x * c.zoom, y: size.height / 2 - p.y * c.zoom };
}
