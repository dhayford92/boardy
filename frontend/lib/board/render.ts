/**
 * Board → standalone SVG (browser only). Shared by thumbnails (ADR-015) and export (ADR-017).
 *
 * Layers are redrawn from document data, not cloned from the live DOM: the DOM carries Tailwind
 * classes, foreignObject text, cursors and selection chrome, none of which survive in a file or
 * when rasterised. An SVG drawn as an image can't load external resources (images, web fonts),
 * so image layers are fetched and inlined as data URLs and text uses the system font.
 */
import { getStroke } from "perfect-freehand";
import { LayerType, isBox, type Layer, type ShapedLayer, type XYWH } from "@/types/canvas";
import { LABEL_FONT_SIZE, LABEL_HEIGHT, capMarker, connectorBounds, connectorGeometry } from "./connector";
import { boundsOf, frameContents, rotatedBounds, svgPathFromStroke } from "./geometry";
import { DEFAULT_RADIUS, alignOf, fontSizeOf, shapePaint, shapePath, textBox, textColorOf } from "./shapes";

export const FRAME_TITLE_HEIGHT = 26; // frame titles sit above the box (layer-preview.tsx)
const FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const STROKE = { size: 12, thinning: 0.5, smoothing: 0.5, streamline: 0.5 };
const MAX_IMAGES = 200;

/** Layer values come from a shared document: escape everything that goes into the markup. */
function esc(value: string | number): string {
  return String(value).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

// ==== text ====================================================================

let measureCtx: CanvasRenderingContext2D | null = null;
function textWidth(text: string, fontSize: number, weight = 400): number {
  measureCtx ??= document.createElement("canvas").getContext("2d");
  if (!measureCtx) return text.length * fontSize * 0.55;
  measureCtx.font = `${weight} ${fontSize}px ${FONT}`;
  return measureCtx.measureText(text).width;
}

/** Greedy word wrap using real text metrics; words wider than a line break anywhere (like
 * the canvas' `overflow-wrap: anywhere`). The last visible line gets an ellipsis if cut. */
export function wrapText(text: string, width: number, fontSize: number, maxLines: number, weight = 400): string[] {
  const fits = (s: string) => textWidth(s, fontSize, weight) <= width;
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const word of paragraph.split(" ")) {
      const next = line ? `${line} ${word}` : word;
      if (fits(next)) {
        line = next;
        continue;
      }
      if (line) lines.push(line);
      line = "";
      let rest = word;
      while (rest && !fits(rest)) {
        let n = rest.length - 1;
        while (n > 1 && !fits(rest.slice(0, n))) n--;
        lines.push(rest.slice(0, Math.max(1, n)));
        rest = rest.slice(Math.max(1, n));
      }
      line = rest;
    }
    lines.push(line);
  }
  if (lines.length > maxLines) {
    lines.length = maxLines;
    let last = lines[maxLines - 1];
    while (last && !fits(`${last}…`)) last = last.slice(0, -1);
    lines[maxLines - 1] = `${last}…`;
  }
  return lines;
}

/** Multi-line text in a box with the layer's text style, mirroring the canvas' p-2 + line-height
 * 1.2 (vertically centred, horizontally per `align`). */
function textBlock(box: XYWH, value: string, layer: Layer & XYWH): string {
  const fontSize = fontSizeOf(layer);
  if (!value.trim() || fontSize <= 0) return "";
  const bold = "bold" in layer && !!layer.bold;
  const italic = "italic" in layer && !!layer.italic;
  const align = alignOf(layer);
  const lineHeight = fontSize * 1.2;
  const maxLines = Math.max(1, Math.floor((box.height - 16) / lineHeight));
  const lines = wrapText(value, Math.max(1, box.width - 16), fontSize, maxLines, bold ? 700 : 400);
  const x = align === "left" ? box.x + 8 : align === "right" ? box.x + box.width - 8 : box.x + box.width / 2;
  const anchor = align === "left" ? "start" : align === "right" ? "end" : "middle";
  const top = box.y + box.height / 2 - (lines.length * lineHeight) / 2 + lineHeight / 2;
  const spans = lines.map((l, i) => `<tspan x="${x}" y="${top + i * lineHeight}">${esc(l)}</tspan>`).join("");
  return (
    `<text font-family="${esc(FONT)}" font-size="${fontSize}" font-weight="${bold ? 700 : 400}"` +
    `${italic ? ' font-style="italic"' : ""} fill="${esc(textColorOf(layer))}" text-anchor="${anchor}"` +
    ` dominant-baseline="central" xml:space="preserve">${spans}</text>`
  );
}

/** Fill + border attributes for shapes (ADR-023). */
function paintAttrs(layer: ShapedLayer): string {
  const p = shapePaint(layer);
  return (
    `fill="${esc(p.fill)}" fill-opacity="${p.fillOpacity}" stroke="${esc(p.stroke)}" stroke-width="${p.strokeWidth}"` +
    `${p.strokeDasharray ? ` stroke-dasharray="${p.strokeDasharray}"` : ""} stroke-linejoin="round"`
  );
}

/** A connector's label: one line on a white pill, like the canvas. */
function connectorLabel(label: string, mid: { x: number; y: number }): string {
  const text = wrapText(label.replace(/\s+/g, " ").trim(), 384, LABEL_FONT_SIZE, 1)[0] ?? "";
  if (!text) return "";
  const w = textWidth(text, LABEL_FONT_SIZE) + 16;
  return (
    `<rect x="${mid.x - w / 2}" y="${mid.y - LABEL_HEIGHT / 2}" width="${w}" height="${LABEL_HEIGHT}" rx="6" fill="#ffffff" stroke="#e5e5e5"/>` +
    `<text x="${mid.x}" y="${mid.y}" font-family="${esc(FONT)}" font-size="${LABEL_FONT_SIZE}" fill="#1f2937" text-anchor="middle"` +
    ` dominant-baseline="central" xml:space="preserve">${esc(text)}</text>`
  );
}

// ==== layers ==================================================================

function layerSvg(id: string, layer: Layer, layers: Map<string, Layer>, images: Map<string, string>): string {
  switch (layer.type) {
    case LayerType.Rectangle: {
      const rx = Math.min(layer.radius ?? DEFAULT_RADIUS, layer.width / 2, layer.height / 2);
      return (
        `<rect x="${layer.x}" y="${layer.y}" width="${layer.width}" height="${layer.height}" rx="${rx}" ${paintAttrs(layer)}/>` +
        textBlock(textBox(layer), layer.text ?? "", layer)
      );
    }
    case LayerType.Ellipse:
      return (
        `<ellipse cx="${layer.x + layer.width / 2}" cy="${layer.y + layer.height / 2}" rx="${layer.width / 2}" ry="${layer.height / 2}" ${paintAttrs(layer)}/>` +
        textBlock(textBox(layer), layer.text ?? "", layer)
      );
    case LayerType.Shape:
      return `<path d="${shapePath(layer.kind, layer)}" ${paintAttrs(layer)}/>` + textBlock(textBox(layer), layer.text ?? "", layer);
    case LayerType.Path:
      return `<path transform="translate(${layer.x} ${layer.y})" d="${esc(svgPathFromStroke(getStroke(layer.points, { ...STROKE, size: layer.size ?? STROKE.size })))}" fill="${esc(layer.fill)}"/>`;
    case LayerType.Text:
      return textBlock(layer, layer.value, layer);
    case LayerType.Note:
      return (
        `<rect x="${layer.x}" y="${layer.y}" width="${layer.width}" height="${layer.height}" rx="6" fill="${esc(layer.fill)}"/>` +
        textBlock(layer, layer.value, layer)
      );
    case LayerType.Frame: {
      const title = wrapText(layer.title.replace(/\s+/g, " "), layer.width, 14, 1, 500)[0] ?? "";
      return (
        `<rect x="${layer.x}" y="${layer.y}" width="${layer.width}" height="${layer.height}" rx="4" fill="${esc(layer.fill)}" stroke="#a3a3a3"/>` +
        `<text x="${layer.x}" y="${layer.y - FRAME_TITLE_HEIGHT / 2 - 1}" font-family="${esc(FONT)}" font-size="14" font-weight="500" fill="#525252" dominant-baseline="central">${esc(title)}</text>`
      );
    }
    case LayerType.Image: {
      const href = images.get(layer.asset_id);
      return href
        ? `<image href="${esc(href)}" x="${layer.x}" y="${layer.y}" width="${layer.width}" height="${layer.height}" preserveAspectRatio="none"/>`
        : `<rect x="${layer.x}" y="${layer.y}" width="${layer.width}" height="${layer.height}" fill="#e5e5e5"/>`; // not loadable
    }
    case LayerType.Connector: {
      const from = layers.get(layer.from_id);
      const to = layers.get(layer.to_id);
      if (!isBox(from) || !isBox(to)) return "";
      const g = connectorGeometry(layer, from, to);
      const markers: string[] = [];
      const ref = (which: "s" | "e", cap: typeof g.startCap) => {
        const m = capMarker(cap, g.width);
        if (!m) return "";
        const mid = `c${which}-${esc(id)}`;
        markers.push(
          `<marker id="${mid}" viewBox="0 0 10 10" refX="${m.refX}" refY="5" markerUnits="userSpaceOnUse" markerWidth="${m.size}" markerHeight="${m.size}" orient="auto-start-reverse">` +
            `<path d="${m.path}" fill="${esc(layer.fill)}"/></marker>`,
        );
        return ` marker-${which === "s" ? "start" : "end"}="url(#${mid})"`;
      };
      const attrs = ref("s", g.startCap) + ref("e", g.endCap);
      return (
        (markers.length ? `<defs>${markers.join("")}</defs>` : "") +
        `<path d="${g.d}" fill="none" stroke="${esc(layer.fill)}" stroke-width="${g.width}" stroke-linejoin="round"` +
        `${g.dash ? ` stroke-dasharray="${g.dash}"` : ""}${attrs}/>` +
        connectorLabel(layer.label ?? "", g.mid)
      );
    }
  }
}

/**
 * The layer ids to draw, in z-order. With `ids` (a selection): those layers, everything inside
 * selected frames, and connectors whose both ends are included.
 */
export function pickLayers(order: string[], layers: Map<string, Layer>, ids?: Iterable<string>): string[] {
  if (!ids) return order;
  const set = new Set(ids);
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

/** Bounds of what will be drawn: boxes (frames including their titles) and connectors. */
export function contentBounds(ids: string[], layers: Map<string, Layer>): XYWH | null {
  const boxes: XYWH[] = [];
  for (const id of ids) {
    const l = layers.get(id);
    if (l?.type === LayerType.Frame) boxes.push({ ...l, y: l.y - FRAME_TITLE_HEIGHT, height: l.height + FRAME_TITLE_HEIGHT });
    else if (isBox(l)) boxes.push(rotatedBounds(l));
    else if (l?.type === LayerType.Connector) {
      const from = layers.get(l.from_id);
      const to = layers.get(l.to_id);
      if (isBox(from) && isBox(to)) {
        boxes.push(connectorBounds(l, connectorGeometry(l, from, to)));
      }
    }
  }
  return boundsOf(boxes);
}

// ==== images ==================================================================

/** Fetch an image asset (same-origin redirect → presigned storage URL) as a data URL whose
 * longest side is at most `maxSide` pixels. */
async function inlineImage(assetId: string, maxSide: number): Promise<string | null> {
  try {
    const res = await fetch(`/assets/${encodeURIComponent(assetId)}`);
    if (!res.ok) return null;
    const bitmap = await createImageBitmap(await res.blob());
    const ratio = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
    canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return canvas.toDataURL("image/png");
  } catch {
    return null; // storage CORS, deleted asset, decode failure: drawn as a grey box
  }
}

/** Inline every image layer among `ids`, each sized for how large it is drawn at `scale`. */
async function inlineImages(ids: string[], layers: Map<string, Layer>, scale: number, cap: number): Promise<Map<string, string>> {
  const needed = new Map<string, number>(); // asset id → largest drawn side in output pixels
  for (const id of ids) {
    const l = layers.get(id);
    if (l?.type !== LayerType.Image) continue;
    const side = Math.ceil(Math.max(l.width, l.height) * scale);
    needed.set(l.asset_id, Math.max(needed.get(l.asset_id) ?? 0, side));
  }
  const images = new Map<string, string>();
  await Promise.all(
    [...needed].slice(0, MAX_IMAGES).map(async ([assetId, side]) => {
      const url = await inlineImage(assetId, Math.min(cap, Math.max(1, side)));
      if (url) images.set(assetId, url);
    }),
  );
  return images;
}

// ==== SVG + raster ============================================================

export interface SvgOptions {
  ids: string[]; // from pickLayers
  layers: Map<string, Layer>;
  view: XYWH; // canvas-space region shown
  width: number; // output size in pixels
  height: number;
  background: string | null; // null = transparent
  imageCap: number; // longest side of an inlined image, in pixels
}

export async function renderSvg({ ids, layers, view, width, height, background, imageCap }: SvgOptions): Promise<string> {
  const images = await inlineImages(ids, layers, width / view.width, imageCap);
  const body = ids
    .map((id) => {
      const layer = layers.get(id);
      if (!layer) return "";
      const svg = layerSvg(id, layer, layers, images);
      if (isBox(layer) && layer.rotation)
        return `<g transform="rotate(${layer.rotation} ${layer.x + layer.width / 2} ${layer.y + layer.height / 2})">${svg}</g>`;
      return svg;
    })
    .join("");
  const bg = background
    ? `<rect x="${view.x}" y="${view.y}" width="${view.width}" height="${view.height}" fill="${esc(background)}"/>`
    : "";
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${view.x} ${view.y} ${view.width} ${view.height}">` +
    `${bg}${body}</svg>`
  );
}

/** Draw an SVG string onto a canvas of the given size and export it as PNG. */
export async function rasterize(svg: string, width: number, height: number): Promise<Blob | null> {
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, width, height);
    return await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  } finally {
    URL.revokeObjectURL(url);
  }
}
