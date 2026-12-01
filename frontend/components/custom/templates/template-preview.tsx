"use client";
import { useEffect, useState } from "react";
import { contentBounds, renderSvg } from "@/lib/board/render";
import type { Layer } from "@/types/canvas";

const W = 320;
const H = 200;
const PAD = 24;

/** Draws a built-in template's layers with the shared board renderer (no network: built-ins
 * have no images). Shows a plain panel until the first render. */
export default function TemplatePreview({ layers }: { layers: (Record<string, unknown> & { id: string })[] }) {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const map = new Map<string, Layer>(layers.map(({ id, ...rest }) => [id, rest as unknown as Layer]));
    const order = layers.map((l) => l.id);
    const bounds = contentBounds(order, map);
    if (!bounds) return;
    const box = { x: bounds.x - PAD, y: bounds.y - PAD, width: bounds.width + PAD * 2, height: bounds.height + PAD * 2 };
    const scale = Math.min(W / box.width, H / box.height);
    const view = {
      x: box.x + box.width / 2 - W / scale / 2,
      y: box.y + box.height / 2 - H / scale / 2,
      width: W / scale,
      height: H / scale,
    };
    void renderSvg({ ids: order, layers: map, view, width: W, height: H, background: "#f5f5f5", imageCap: 1 }).then((svg) => {
      if (!cancelled) setSrc(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
    });
    return () => {
      cancelled = true;
    };
  }, [layers]);

  return src ? (
    // eslint-disable-next-line @next/next/no-img-element -- a generated data URL, nothing to optimise
    <img src={src} alt="" className="h-full w-full object-contain" />
  ) : (
    <div className="h-full w-full bg-neutral-100" />
  );
}
