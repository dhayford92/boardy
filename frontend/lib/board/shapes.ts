/**
 * Shape library + style resolution (ADR-023). Shared by the live canvas (layer-preview.tsx) and
 * the SVG renderer (render.ts: export, thumbnails), so both draw shapes and text the same way.
 * Every style field is optional; the defaults here reproduce the pre-M5a look.
 */
import { LayerType, ShapeKind, type Layer, type ShapedLayer, type TextAlign, type XYWH } from "@/types/canvas";
import { contrastText, layerFontSize } from "./geometry";

export const SHAPE_LIBRARY: { kind: ShapeKind; label: string }[] = [
  { kind: ShapeKind.Triangle, label: "Triangle" },
  { kind: ShapeKind.Diamond, label: "Diamond" },
  { kind: ShapeKind.Hexagon, label: "Hexagon" },
  { kind: ShapeKind.Star, label: "Star" },
  { kind: ShapeKind.Parallelogram, label: "Parallelogram" },
  { kind: ShapeKind.Cylinder, label: "Cylinder" },
  { kind: ShapeKind.Arrow, label: "Arrow" },
  { kind: ShapeKind.Speech, label: "Speech bubble" },
];

export const DEFAULT_RADIUS = 6;
export const DEFAULT_STROKE_WIDTH = 2;
const n = (v: number) => Math.round(v * 100) / 100; // compact path numbers

/** SVG path (absolute coordinates) for a library shape filling box `b`. */
export function shapePath(kind: ShapeKind, { x, y, width: w, height: h }: XYWH): string {
  switch (kind) {
    case ShapeKind.Triangle:
      return `M${n(x + w / 2)} ${n(y)}L${n(x + w)} ${n(y + h)}L${n(x)} ${n(y + h)}Z`;
    case ShapeKind.Diamond:
      return `M${n(x + w / 2)} ${n(y)}L${n(x + w)} ${n(y + h / 2)}L${n(x + w / 2)} ${n(y + h)}L${n(x)} ${n(y + h / 2)}Z`;
    case ShapeKind.Hexagon: {
      const i = Math.min(w * 0.25, h * 0.58);
      return `M${n(x + i)} ${n(y)}L${n(x + w - i)} ${n(y)}L${n(x + w)} ${n(y + h / 2)}L${n(x + w - i)} ${n(y + h)}L${n(x + i)} ${n(y + h)}L${n(x)} ${n(y + h / 2)}Z`;
    }
    case ShapeKind.Star: {
      const cx = x + w / 2;
      const cy = y + h / 2;
      const pts = Array.from({ length: 10 }, (_, k) => {
        const r = k % 2 === 0 ? 1 : 0.45;
        const a = -Math.PI / 2 + (k * Math.PI) / 5;
        return `${n(cx + Math.cos(a) * (w / 2) * r)} ${n(cy + Math.sin(a) * (h / 2) * r)}`;
      });
      return `M${pts.join("L")}Z`;
    }
    case ShapeKind.Parallelogram: {
      const s = w * 0.2;
      return `M${n(x + s)} ${n(y)}L${n(x + w)} ${n(y)}L${n(x + w - s)} ${n(y + h)}L${n(x)} ${n(y + h)}Z`;
    }
    case ShapeKind.Cylinder: {
      const e = Math.min(h * 0.15, w * 0.25); // the rim ellipse's vertical radius
      const rx = n(w / 2);
      // Body (top back arc, side, bottom front arc), then the top rim's front arc.
      return (
        `M${n(x)} ${n(y + e)}A${rx} ${n(e)} 0 0 1 ${n(x + w)} ${n(y + e)}L${n(x + w)} ${n(y + h - e)}` +
        `A${rx} ${n(e)} 0 0 1 ${n(x)} ${n(y + h - e)}Z` +
        `M${n(x)} ${n(y + e)}A${rx} ${n(e)} 0 0 0 ${n(x + w)} ${n(y + e)}`
      );
    }
    case ShapeKind.Arrow: {
      const head = x + w * 0.6;
      return (
        `M${n(x)} ${n(y + h * 0.25)}L${n(head)} ${n(y + h * 0.25)}L${n(head)} ${n(y)}L${n(x + w)} ${n(y + h / 2)}` +
        `L${n(head)} ${n(y + h)}L${n(head)} ${n(y + h * 0.75)}L${n(x)} ${n(y + h * 0.75)}Z`
      );
    }
    case ShapeKind.Speech: {
      const b = y + h * 0.8; // bottom of the bubble; the tail goes below
      const r = Math.min(12, w / 8, h / 8);
      return (
        `M${n(x + r)} ${n(y)}H${n(x + w - r)}Q${n(x + w)} ${n(y)} ${n(x + w)} ${n(y + r)}V${n(b - r)}` +
        `Q${n(x + w)} ${n(b)} ${n(x + w - r)} ${n(b)}H${n(x + w * 0.45)}L${n(x + w * 0.22)} ${n(y + h)}L${n(x + w * 0.28)} ${n(b)}` +
        `H${n(x + r)}Q${n(x)} ${n(b)} ${n(x)} ${n(b - r)}V${n(y + r)}Q${n(x)} ${n(y)} ${n(x + r)} ${n(y)}Z`
      );
    }
  }
}

/** The area inside a layer where its text goes (so labels stay inside the outline). */
export function textBox(layer: Layer & XYWH): XYWH {
  const { x, y, width: w, height: h } = layer;
  const inset = (fx: number, fy: number): XYWH => ({ x: x + w * fx, y: y + h * fy, width: w * (1 - 2 * fx), height: h * (1 - 2 * fy) });
  if (layer.type === LayerType.Ellipse) return inset(0.146, 0.146); // the inscribed rectangle
  if (layer.type !== LayerType.Shape) return { x, y, width: w, height: h };
  switch (layer.kind) {
    case ShapeKind.Triangle:
      return { x: x + w * 0.25, y: y + h * 0.45, width: w * 0.5, height: h * 0.5 };
    case ShapeKind.Diamond:
      return inset(0.25, 0.25);
    case ShapeKind.Hexagon:
    case ShapeKind.Parallelogram:
      return inset(0.2, 0.05);
    case ShapeKind.Star:
      return inset(0.3, 0.32);
    case ShapeKind.Cylinder: {
      const e = Math.min(h * 0.15, w * 0.25);
      return { x, y: y + e * 2, width: w, height: Math.max(0, h - e * 3) };
    }
    case ShapeKind.Arrow:
      return { x, y: y + h * 0.25, width: w * 0.75, height: h * 0.5 };
    case ShapeKind.Speech:
      return { x, y, width: w, height: h * 0.8 };
  }
}

/** Font size in px: the layer's own, or one that scales with its text area. */
export function fontSizeOf(layer: Layer & XYWH): number {
  if ("font_size" in layer && layer.font_size) return layer.font_size;
  if (layer.type === LayerType.Text) return layerFontSize(layer.width, layer.height, false);
  if (layer.type === LayerType.Note) return layerFontSize(layer.width, layer.height, true);
  const box = textBox(layer);
  return Math.round(Math.max(12, Math.min(28, box.height * 0.3, box.width * 0.2)));
}

export function textColorOf(layer: Layer): string {
  if ("text_color" in layer && layer.text_color) return layer.text_color;
  if (layer.type === LayerType.Text) return layer.fill; // plain text: its fill IS the text colour
  if ("fill" in layer) {
    const opacity = "fill_opacity" in layer ? (layer.fill_opacity ?? 1) : 1;
    return opacity < 0.5 ? "#1f2937" : contrastText(layer.fill); // see-through fill: dark text
  }
  return "#1f2937";
}

export function alignOf(layer: Layer): TextAlign {
  return ("align" in layer && layer.align) || "center";
}

/** The text a layer shows (notes/text use `value`, shapes `text`). */
export function textOf(layer: Layer): string {
  if (layer.type === LayerType.Text || layer.type === LayerType.Note) return layer.value;
  if ("text" in layer && typeof layer.text === "string") return layer.text;
  return "";
}

export function dashArray(layer: ShapedLayer): string | undefined {
  const w = layer.stroke_width ?? DEFAULT_STROKE_WIDTH;
  if (layer.stroke_dash === "dashed") return `${w * 4} ${w * 2.5}`;
  if (layer.stroke_dash === "dotted") return `${w} ${w * 1.8}`;
  return undefined;
}

/** SVG attributes for a shape's fill + border. */
export function shapePaint(layer: ShapedLayer) {
  const stroke = layer.stroke || undefined;
  return {
    fill: layer.fill,
    fillOpacity: layer.fill_opacity ?? 1,
    stroke: stroke ?? "none",
    strokeWidth: stroke ? (layer.stroke_width ?? DEFAULT_STROKE_WIDTH) : 0,
    strokeDasharray: stroke ? dashArray(layer) : undefined,
    strokeLinejoin: "round" as const,
  };
}
