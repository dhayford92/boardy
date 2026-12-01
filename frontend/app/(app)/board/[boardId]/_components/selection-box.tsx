"use client";
import { memo } from "react";
import { Side, type XYWH } from "@/types/canvas";

const HANDLE = 8;
const ROTATE_OFFSET = 24; // screen px between the box and the rotate handle

const HANDLES: { corner: Side; cursor: string; at: (b: XYWH) => [number, number] }[] = [
  { corner: Side.Top | Side.Left, cursor: "nwse-resize", at: (b) => [b.x, b.y] },
  { corner: Side.Top, cursor: "ns-resize", at: (b) => [b.x + b.width / 2, b.y] },
  { corner: Side.Top | Side.Right, cursor: "nesw-resize", at: (b) => [b.x + b.width, b.y] },
  { corner: Side.Right, cursor: "ew-resize", at: (b) => [b.x + b.width, b.y + b.height / 2] },
  { corner: Side.Bottom | Side.Right, cursor: "nwse-resize", at: (b) => [b.x + b.width, b.y + b.height] },
  { corner: Side.Bottom, cursor: "ns-resize", at: (b) => [b.x + b.width / 2, b.y + b.height] },
  { corner: Side.Bottom | Side.Left, cursor: "nesw-resize", at: (b) => [b.x, b.y + b.height] },
  { corner: Side.Left, cursor: "ew-resize", at: (b) => [b.x, b.y + b.height / 2] },
];

interface SelectionBoxProps {
  bounds: XYWH; // a single layer: its unrotated box; several: their axis-aligned bounds
  rotation?: number; // single layer only (ADR-024)
  zoom: number;
  showHandles: boolean; // resize a single, unlocked layer
  locked?: boolean; // dashed outline, no handles
  onResizeStart: (corner: Side, bounds: XYWH) => void;
  onRotateStart?: () => void; // shown when given
}

export const SelectionBox = memo(function SelectionBox({ bounds, rotation = 0, zoom, showHandles, locked, onResizeStart, onRotateStart }: SelectionBoxProps) {
  const size = HANDLE / zoom; // constant on-screen size at any zoom
  const cx = bounds.x + bounds.width / 2;
  const cy = bounds.y + bounds.height / 2;
  const knobY = bounds.y - ROTATE_OFFSET / zoom;
  return (
    <g transform={rotation ? `rotate(${rotation} ${cx} ${cy})` : undefined}>
      <rect
        className="pointer-events-none fill-transparent stroke-blue-500"
        strokeWidth={1 / zoom}
        strokeDasharray={locked ? `${4 / zoom} ${3 / zoom}` : undefined}
        x={bounds.x}
        y={bounds.y}
        width={bounds.width}
        height={bounds.height}
      />
      {onRotateStart && !locked && (
        <>
          <line className="pointer-events-none stroke-blue-500" strokeWidth={1 / zoom} x1={cx} y1={bounds.y} x2={cx} y2={knobY} />
          <circle
            aria-label="Rotate"
            className="fill-white stroke-blue-500"
            strokeWidth={1 / zoom}
            cx={cx}
            cy={knobY}
            r={size * 0.65}
            style={{ cursor: "grab" }}
            onPointerDown={(e) => {
              e.stopPropagation();
              onRotateStart();
            }}
          />
        </>
      )}
      {showHandles &&
        !locked &&
        HANDLES.map(({ corner, cursor, at }) => {
          const [hx, hy] = at(bounds);
          return (
            <rect
              key={corner}
              className="fill-white stroke-blue-500"
              strokeWidth={1 / zoom}
              x={hx - size / 2}
              y={hy - size / 2}
              width={size}
              height={size}
              style={{ cursor }}
              onPointerDown={(e) => {
                e.stopPropagation();
                onResizeStart(corner, bounds);
              }}
            />
          );
        })}
    </g>
  );
});
