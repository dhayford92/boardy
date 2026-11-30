"use client";
import { memo, useEffect, useRef } from "react";
import { getStroke } from "perfect-freehand";
import { useLayer } from "@/hooks/use-board-store";
import { contrastText, svgPathFromStroke } from "@/lib/board/geometry";
import type { BoardStore } from "@/lib/board/store";
import { LayerType, type Layer } from "@/types/canvas";

interface LayerPreviewProps {
  id: string;
  store: BoardStore;
  outline?: string; // a peer's colour when they have it selected
  editing: boolean;
  onPointerDown: (e: React.PointerEvent, id: string) => void;
  onTextChange: (id: string, value: string) => void;
  onEditEnd: () => void;
}

/** One layer. memo + per-id store subscription: only changed layers re-render. */
export const LayerPreview = memo(function LayerPreview({ id, store, outline, editing, onPointerDown, onTextChange, onEditEnd }: LayerPreviewProps) {
  const layer = useLayer(store, id);
  if (!layer) return null;
  const common = {
    onPointerDown: (e: React.PointerEvent) => onPointerDown(e, id),
    style: outline ? { outline: `2px solid ${outline}`, outlineOffset: 2 } : undefined,
  };

  switch (layer.type) {
    case LayerType.Rectangle:
      return <rect {...common} x={layer.x} y={layer.y} width={layer.width} height={layer.height} rx={6} fill={layer.fill} stroke="transparent" strokeWidth={1} />;
    case LayerType.Ellipse:
      return (
        <ellipse
          {...common}
          cx={layer.x + layer.width / 2}
          cy={layer.y + layer.height / 2}
          rx={layer.width / 2}
          ry={layer.height / 2}
          fill={layer.fill}
        />
      );
    case LayerType.Path:
      return <PathShape layer={layer} {...common} />;
    case LayerType.Text:
    case LayerType.Note:
      return <TextShape layer={layer} editing={editing} common={common} onChange={(v) => onTextChange(id, v)} onEditEnd={onEditEnd} />;
  }
});

function PathShape({ layer, ...rest }: { layer: Extract<Layer, { type: LayerType.Path }> } & React.SVGProps<SVGPathElement>) {
  const d = svgPathFromStroke(getStroke(layer.points, { size: 12, thinning: 0.5, smoothing: 0.5, streamline: 0.5 }));
  return <path {...rest} d={d} transform={`translate(${layer.x} ${layer.y})`} fill={layer.fill} />;
}

function fontSize(width: number, height: number, isNote: boolean): number {
  return Math.min(96, height * (isNote ? 0.15 : 0.5), width * (isNote ? 0.15 : 0.5));
}

function TextShape({
  layer,
  editing,
  common,
  onChange,
  onEditEnd,
}: {
  layer: Extract<Layer, { type: LayerType.Text | LayerType.Note }>;
  editing: boolean;
  common: { onPointerDown: (e: React.PointerEvent) => void; style?: React.CSSProperties };
  onChange: (value: string) => void;
  onEditEnd: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const isNote = layer.type === LayerType.Note;

  // Keep the DOM in sync with remote edits, but never clobber the caret while we're typing.
  useEffect(() => {
    if (ref.current && !editing && ref.current.innerText !== layer.value) ref.current.innerText = layer.value;
  }, [layer.value, editing]);
  useEffect(() => {
    if (editing && ref.current) {
      ref.current.focus();
      document.getSelection()?.selectAllChildren(ref.current);
      document.getSelection()?.collapseToEnd();
    }
  }, [editing]);

  return (
    <foreignObject {...common} x={layer.x} y={layer.y} width={layer.width} height={layer.height}
      style={{ ...common.style, background: isNote ? layer.fill : "transparent", borderRadius: isNote ? 6 : 0, boxShadow: isNote ? "0 1px 3px rgb(0 0 0 / 0.2)" : undefined }}>
      <div
        ref={ref}
        role="textbox"
        aria-label={isNote ? "Sticky note text" : "Text"}
        contentEditable={editing}
        suppressContentEditableWarning
        onInput={(e) => onChange(e.currentTarget.innerText)}
        onKeyDown={(e) => {
          e.stopPropagation(); // typing must not trigger canvas shortcuts (Delete, Ctrl+Z, ...)
          if (e.key === "Escape") {
            e.currentTarget.blur();
            onEditEnd();
          }
        }}
        className="flex h-full w-full items-center justify-center p-2 text-center outline-none"
        style={{
          fontSize: fontSize(layer.width, layer.height, isNote),
          color: isNote ? contrastText(layer.fill) : layer.fill,
          cursor: editing ? "text" : "default",
          whiteSpace: "pre-wrap",
          overflowWrap: "anywhere",
          lineHeight: 1.2,
        }}
      />
    </foreignObject>
  );
}
