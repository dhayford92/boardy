"use client";
import { memo } from "react";
import { Side, type XYWH } from "@/types/canvas";

const HANDLE = 8;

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
  bounds: XYWH;
  zoom: number;
  showHandles: boolean; // resize only a single layer
  onResizeStart: (corner: Side, bounds: XYWH) => void;
}

export const SelectionBox = memo(function SelectionBox({ bounds, zoom, showHandles, onResizeStart }: SelectionBoxProps) {
  const size = HANDLE / zoom; // constant on-screen size at any zoom
  return (
    <g>
      <rect
        className="pointer-events-none fill-transparent stroke-blue-500"
        strokeWidth={1 / zoom}
        x={bounds.x}
        y={bounds.y}
        width={bounds.width}
        height={bounds.height}
      />
      {showHandles &&
        HANDLES.map(({ corner, cursor, at }) => {
          const [cx, cy] = at(bounds);
          return (
            <rect
              key={corner}
              className="fill-white stroke-blue-500"
              strokeWidth={1 / zoom}
              x={cx - size / 2}
              y={cy - size / 2}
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
