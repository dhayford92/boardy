/**
 * Board export to PNG, SVG and PDF, entirely in the browser (ADR-017). Uses the same renderer
 * as thumbnails (render.ts). Viewers can export too: it only reads what they can already see.
 */
import type { Layer } from "@/types/canvas";
import { contentBounds, pickLayers, rasterize, renderSvg } from "./render";

export type ExportFormat = "png" | "svg" | "pdf";

const PAD = 40; // canvas units of margin around the content
const BACKGROUND = "#ffffff";
const PNG_SCALE = 2; // crisp on high-DPI screens and in print
const MAX_SIDE = 8192; // browsers refuse larger canvases (and some, smaller areas)
const MAX_AREA = 40_000_000; // pixels; well under Chrome's ~268M canvas limit, kind to memory
const PDF_MAX_PT = 14_400; // largest page the PDF format allows (200 in)
const SVG_IMAGE_CAP = 2048;
const RASTER_IMAGE_CAP = 4096;

export interface ExportInput {
  title: string;
  order: string[];
  layers: Map<string, Layer>;
  selection?: string[]; // export only these (plus frame contents and connectors between them)
}

/** Largest scale ≤ `wanted` that keeps a width×height drawing inside canvas limits. */
function safeScale(width: number, height: number, wanted: number): number {
  return Math.min(wanted, MAX_SIDE / width, MAX_SIDE / height, Math.sqrt(MAX_AREA / (width * height)));
}

function fileName(title: string, format: ExportFormat): string {
  const base = title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-").replace(/\s+/g, " ").trim().slice(0, 100);
  return `${base || "board"}.${format}`;
}

function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000); // let the download start first
}

async function toPng(svg: string, width: number, height: number): Promise<Blob> {
  const png = await rasterize(svg, width, height);
  if (!png) throw new Error("Your browser couldn't draw the board. Try SVG instead.");
  return png;
}

/**
 * Export the board (or the selection) and download it. Throws with a user-facing message;
 * resolves to false when there was nothing to export.
 */
export async function exportBoard(format: ExportFormat, { title, order, layers, selection }: ExportInput): Promise<boolean> {
  const ids = pickLayers(order, layers, selection?.length ? selection : undefined);
  const bounds = contentBounds(ids, layers);
  if (!bounds) return false;
  const view = { x: bounds.x - PAD, y: bounds.y - PAD, width: bounds.width + PAD * 2, height: bounds.height + PAD * 2 };

  if (format === "svg") {
    const width = Math.ceil(view.width);
    const height = Math.ceil(view.height);
    const svg = await renderSvg({ ids, layers, view, width, height, background: BACKGROUND, imageCap: SVG_IMAGE_CAP });
    download(new Blob([`<?xml version="1.0" encoding="UTF-8"?>\n${svg}`], { type: "image/svg+xml" }), fileName(title, "svg"));
    return true;
  }

  const scale = safeScale(view.width, view.height, PNG_SCALE);
  const width = Math.max(1, Math.round(view.width * scale));
  const height = Math.max(1, Math.round(view.height * scale));
  const svg = await renderSvg({ ids, layers, view, width, height, background: BACKGROUND, imageCap: RASTER_IMAGE_CAP });
  const png = await toPng(svg, width, height);

  if (format === "png") {
    download(png, fileName(title, "png"));
    return true;
  }

  // PDF: one page the size of the board (1 canvas px = 0.75 pt), the PNG drawn edge to edge.
  // Raster, not vector: text isn't selectable, but it looks exactly like the PNG (ADR-017).
  const { jsPDF } = await import("jspdf"); // ~350 kB: only loaded when someone exports a PDF
  const fit = Math.min(1, PDF_MAX_PT / (view.width * 0.75), PDF_MAX_PT / (view.height * 0.75));
  const pageW = view.width * 0.75 * fit;
  const pageH = view.height * 0.75 * fit;
  const pdf = new jsPDF({ orientation: pageW >= pageH ? "landscape" : "portrait", unit: "pt", format: [pageW, pageH], compress: true });
  pdf.setProperties({ title, creator: "Boardy" });
  pdf.addImage(new Uint8Array(await png.arrayBuffer()), "PNG", 0, 0, pageW, pageH, undefined, "FAST");
  download(pdf.output("blob"), fileName(title, "pdf"));
  return true;
}
