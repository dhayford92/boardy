/**
 * Board preview thumbnails (browser only, ADR-015): render the board with the shared renderer
 * (render.ts) into a 640×480 PNG and upload it with the presigned-PUT flow.
 */
import { completeThumbnail, createThumbnailUpload } from "@/lib/actions/boards";
import type { Layer } from "@/types/canvas";
import { contentBounds, rasterize, renderSvg } from "./render";

const WIDTH = 640;
const HEIGHT = 480; // 4:3, letterboxed into the board card
const PAD = 32; // canvas units around the content
const MAX_UPSCALE = 2; // a lone sticky note shouldn't fill the whole preview
const BACKGROUND = "#f5f5f5"; // the canvas background (neutral-100)

/** Render the board as a PNG, or null when there's nothing to draw. */
export async function renderThumbnail(order: string[], layers: Map<string, Layer>, sizeFactor = 1): Promise<Blob | null> {
  const bounds = contentBounds(order, layers);
  if (!bounds) return null;
  const width = Math.round(WIDTH * sizeFactor);
  const height = Math.round(HEIGHT * sizeFactor);
  const box = { x: bounds.x - PAD, y: bounds.y - PAD, width: bounds.width + PAD * 2, height: bounds.height + PAD * 2 };
  const scale = Math.min(width / box.width, height / box.height, MAX_UPSCALE * sizeFactor);
  const vw = width / scale;
  const vh = height / scale;
  const view = { x: box.x + box.width / 2 - vw / 2, y: box.y + box.height / 2 - vh / 2, width: vw, height: vh };
  const svg = await renderSvg({ ids: order, layers, view, width, height, background: BACKGROUND, imageCap: Math.max(width, height) });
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
