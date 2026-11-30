"use client";
import { memo } from "react";
import { BringToFrontIcon, SendToBackIcon, Trash2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Hint } from "@/components/ui/hint";
import { PALETTE } from "@/lib/board/geometry";
import type { Camera, XYWH } from "@/types/canvas";

interface SelectionToolsProps {
  bounds: XYWH;
  camera: Camera;
  onColor: (fill: string) => void;
  onFront: () => void;
  onBack: () => void;
  onDelete: () => void;
}

/** Floating toolbar above the current selection (screen space). */
export const SelectionTools = memo(function SelectionTools({ bounds, camera, onColor, onFront, onBack, onDelete }: SelectionToolsProps) {
  const left = bounds.x * camera.zoom + camera.x + (bounds.width * camera.zoom) / 2;
  const top = bounds.y * camera.zoom + camera.y;
  return (
    <div
      className="bg-background absolute flex -translate-x-1/2 items-center gap-1 rounded-md border p-1.5 shadow-md select-none"
      style={{ left, top: Math.max(top - 56, 8) }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="flex max-w-[164px] flex-wrap gap-1 border-r pr-2" role="group" aria-label="Fill colour">
        {PALETTE.map((color) => (
          <button
            key={color}
            type="button"
            aria-label={`Colour ${color}`}
            onClick={() => onColor(color)}
            className="size-7 rounded-md border border-neutral-300 transition hover:opacity-75"
            style={{ background: color }}
          />
        ))}
      </div>
      <Hint label="Bring to front">
        <Button variant="ghost" size="icon" onClick={onFront} aria-label="Bring to front">
          <BringToFrontIcon />
        </Button>
      </Hint>
      <Hint label="Send to back">
        <Button variant="ghost" size="icon" onClick={onBack} aria-label="Send to back">
          <SendToBackIcon />
        </Button>
      </Hint>
      <div className="border-l pl-1">
        <Hint label="Delete">
          <Button variant="ghost" size="icon" onClick={onDelete} aria-label="Delete selection">
            <Trash2Icon />
          </Button>
        </Hint>
      </div>
    </div>
  );
});
