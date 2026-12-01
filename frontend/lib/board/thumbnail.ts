/**
 * Board preview thumbnails (browser only, ADR-015).
 *
 * The board is redrawn from layer data into a standalone SVG string (not a clone of the live
 * DOM: that carries Tailwind classes, foreignObject text, cursors and selection chrome, none of
 * which survive rasterising), drawn onto a <canvas>, exported as PNG and uploaded with the same
 * presigned-PUT flow as images. An SVG used as an image can't load external resources, so
 * image layers are fetched first and inlined as small data URLs.
 */
import { getStroke } from "perfect-freehand";
import { completeThumbnail, createThumbnailUpload } from "@/lib/actions/boards";
import { LayerType, isBox, type Layer, type XYWH } from "@/types/canvas";
import { boundsOf, connectorEnds, contrastText, layerFontSize, svgPathFromStroke } from "./geometry";

const WIDTH = 640;
const HEIGHT = 480; // 4:3, letterboxed into the board card
const PAD = 32; // canvas units around the content
const MAX_UPSCALE = 2; // a lone sticky note shouldn't fill the whole preview
const MAX_IMAGES = 24;
const BACKGROUND = "#f5f5f5"; // the canvas background (neutral-100)
const FRAME_TITLE_HEIGHT = 26; // frame titles sit above the box (layer-preview.tsx)
const FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
const STROKE = { size: 12, thinning: 0.5, smoothing: 0.5, streamline: 0.5 };

/** Layer values come from a shared document: escape everything that goes into the markup. */
function esc(value: string | number): string {
  return String(value).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** Greedy word wrap by estimated character width; good enough at thumbnail scale. */
function wrap(text: string, width: number, fontSize: number, maxLines: number): string[] {
  const perLine = Math.max(1, Math.floor(width / (fontSize * 0.55)));
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (let word of paragraph.split(" ")) {
      while (word.length > perLine) {
        if (line) lines.push(line);
        line = "";
        lines.push(word.slice(0, perLine));
        word = word.slice(perLine);
      }
      const next = line ? `${line} ${word}` : word;
      if (next.length > perLine) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    lines.push(line);
  }
  if (lines.length > maxLines) {
    lines.length = maxLines;
    lines[maxLines - 1] = `${lines[maxLines - 1].slice(0, Math.max(0, perLine - 1))}…`;
  }
  return lines;
}

/** Centred multi-line text inside a box, mirroring the canvas' p-2 + line-height 1.2. */
function textBlock(box: XYWH, value: string, fontSize: number, color: string): string {
  if (!value.trim() || fontSize <= 0) return "";
  const lineHeight = fontSize * 1.2;
  const maxLines = Math.max(1, Math.floor((box.height - 16) / lineHeight));
  const lines = wrap(value, box.width - 16, fontSize, maxLines);
  const cx = box.x + box.width / 2;
  const top = box.y + box.height / 2 - (lines.length * lineHeight) / 2 + lineHeight / 2;
  const spans = lines.map((l, i) => `<tspan x="${cx}" y="${top + i * lineHeight}">${esc(l)}</tspan>`).join("");
  return `<text font-family="${esc(FONT)}" font-size="${fontSize}" fill="${esc(color)}" text-anchor="middle" dominant-baseline="central">${spans}</text>`;
}

function layerSvg(id: string, layer: Layer, layers: Map<string, Layer>, images: Map<string, string>): string {
  switch (layer.type) {
    case LayerType.Rectangle:
      return `<rect x="${layer.x}" y="${layer.y}" width="${layer.width}" height="${layer.height}" rx="6" fill="${esc(layer.fill)}"/>`;
    case LayerType.Ellipse:
      return `<ellipse cx="${layer.x + layer.width / 2}" cy="${layer.y + layer.height / 2}" rx="${layer.width / 2}" ry="${layer.height / 2}" fill="${esc(layer.fill)}"/>`;
    case LayerType.Path:
      return `<path transform="translate(${layer.x} ${layer.y})" d="${esc(svgPathFromStroke(getStroke(layer.points, STROKE)))}" fill="${esc(layer.fill)}"/>`;
    case LayerType.Text:
      return textBlock(layer, layer.value, layerFontSize(layer.width, layer.height, false), layer.fill);
    case LayerType.Note:
      return (
        `<rect x="${layer.x}" y="${layer.y}" width="${layer.width}" height="${layer.height}" rx="6" fill="${esc(layer.fill)}"/>` +
        textBlock(layer, layer.value, layerFontSize(layer.width, layer.height, true), contrastText(layer.fill))
      );
    case LayerType.Frame: {
      const title = wrap(layer.title.replace(/\s+/g, " "), layer.width, 14, 1)[0] ?? "";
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
      const { x1, y1, x2, y2 } = connectorEnds(from, to);
      const marker = `a-${esc(id)}`;
      return (
        `<defs><marker id="${marker}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">` +
        `<path d="M 0 0 L 10 5 L 0 10 z" fill="${esc(layer.fill)}"/></marker></defs>` +
        `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${esc(layer.fill)}" stroke-width="2" marker-end="url(#${marker})"/>`
      );
    }
  }
}

/** Content bounds, including frame titles drawn above their boxes. */
function contentBounds(order: string[], layers: Map<string, Layer>): XYWH | null {
  const boxes: XYWH[] = [];
  for (const id of order) {
    const l = layers.get(id);
    if (!isBox(l)) continue; // connectors always lie between boxes
    boxes.push(l.type === LayerType.Frame ? { ...l, y: l.y - FRAME_TITLE_HEIGHT, height: l.height + FRAME_TITLE_HEIGHT } : l);
  }
  return boundsOf(boxes);
}

/** Fetch an image asset (same-origin redirect → presigned storage URL) as a downscaled data URL. */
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
    return null; // storage CORS, deleted asset, decode failure: draw a grey box instead
  }
}

async function rasterize(svg: string, width: number, height: number): Promise<Blob | null> {
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, width, height);
  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}

/** Render the board as a PNG, or null when there's nothing to draw. */
export async function renderThumbnail(order: string[], layers: Map<string, Layer>, sizeFactor = 1): Promise<Blob | null> {
  const bounds = contentBounds(order, layers);
  if (!bounds) return null;
  const width = Math.round(WIDTH * sizeFactor);
  const height = Math.round(HEIGHT * sizeFactor);
  const box = { x: bounds.x - PAD, y: bounds.y - PAD, width: bounds.width + PAD * 2, height: bounds.height + PAD * 2 };
  const scale = Math.min(width / box.width, height / box.height, MAX_UPSCALE * sizeFactor);
  const view = { width: width / scale, height: height / scale };
  const view0 = { x: box.x + box.width / 2 - view.width / 2, y: box.y + box.height / 2 - view.height / 2 };

  const images = new Map<string, string>();
  const assetIds = [
    ...new Set(order.map((id) => layers.get(id)).flatMap((l) => (l?.type === LayerType.Image ? [l.asset_id] : []))),
  ].slice(0, MAX_IMAGES);
  const maxSide = Math.ceil(Math.max(width, height) * Math.min(1, MAX_UPSCALE * sizeFactor));
  await Promise.all(
    assetIds.map(async (assetId) => {
      const url = await inlineImage(assetId, maxSide);
      if (url) images.set(assetId, url);
    }),
  );

  const body = order
    .map((id) => {
      const layer = layers.get(id);
      return layer ? layerSvg(id, layer, layers, images) : "";
    })
    .join("");
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${view0.x} ${view0.y} ${view.width} ${view.height}">` +
    `<rect x="${view0.x}" y="${view0.y}" width="${view.width}" height="${view.height}" fill="${BACKGROUND}"/>${body}</svg>`;
  return rasterize(svg, width, height);
}

/**
 * Render and upload the board's preview. Resolves to false when there was nothing to upload
 * (empty board, or too large even at half size); throws on network/API failures.
 */
export async function publishThumbnail(boardId: string, order: string[], layers: Map<string, Layer>): Promise<boolean> {
  let png = await renderThumbnail(order, layers);
  if (!png) return false;

  const ticket = await createThumbnailUpload(boardId);
  if (ticket.error !== null) throw new Error(ticket.error);
  if (png.size > ticket.data.max_bytes) png = await renderThumbnail(order, layers, 0.5);
  if (!png || png.size > ticket.data.max_bytes) return false;

  const put = await fetch(ticket.data.upload_url, { method: "PUT", body: png, headers: ticket.data.upload_headers });
  if (!put.ok) throw new Error(`Thumbnail upload failed (${put.status})`);
  const done = await completeThumbnail(boardId, ticket.data.thumbnail_id);
  if (done.error !== null) throw new Error(done.error);
  return true;
}
