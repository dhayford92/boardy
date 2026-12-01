"use client";
/** One toolbar button for every shape (ADR-023): opens the shape library, then inserts the
 * chosen shape. The button shows the last shape picked. Previews use the real shape geometry. */
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Hint } from "@/components/ui/hint";
import { SHAPE_LIBRARY, shapePath } from "@/lib/board/shapes";
import { cn } from "@/lib/utils";
import { CanvasMode, LayerType, ShapeKind, type CanvasState } from "@/types/canvas";

type Choice = { key: string; label: string; layerType: LayerType.Rectangle | LayerType.Ellipse | LayerType.Shape; kind?: ShapeKind };

const CHOICES: Choice[] = [
  { key: "rectangle", label: "Rectangle", layerType: LayerType.Rectangle },
  { key: "ellipse", label: "Ellipse", layerType: LayerType.Ellipse },
  ...SHAPE_LIBRARY.map((s) => ({ key: s.kind, label: s.label, layerType: LayerType.Shape as const, kind: s.kind })),
];

function Preview({ choice, size = 18 }: { choice: Choice; size?: number }) {
  const box = { x: 1.5, y: 1.5, width: size - 3, height: size - 3 };
  const common = { fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinejoin: "round" as const };
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden className="shrink-0">
      {choice.layerType === LayerType.Rectangle ? (
        <rect {...box} rx={2.5} {...common} />
      ) : choice.layerType === LayerType.Ellipse ? (
        <ellipse cx={size / 2} cy={size / 2} rx={box.width / 2} ry={box.height / 2} {...common} />
      ) : (
        <path d={shapePath(choice.kind!, box)} {...common} />
      )}
    </svg>
  );
}

interface ShapeToolProps {
  canvasState: CanvasState;
  setCanvasState: (state: CanvasState) => void;
  disabled?: boolean;
}

export default function ShapeTool({ canvasState, setCanvasState, disabled }: ShapeToolProps) {
  const [last, setLast] = useState<Choice>(CHOICES[0]);
  const active =
    canvasState.mode === CanvasMode.Inserting
      ? CHOICES.find(
          (c) => c.layerType === canvasState.layerType && (c.layerType !== LayerType.Shape || c.kind === canvasState.shapeKind),
        )
      : undefined;
  const shown = active ?? last;

  return (
    <DropdownMenu>
      <Hint label="Shapes" side="right" sideOffset={14}>
        <DropdownMenuTrigger asChild>
          <Button
            size="icon"
            variant="ghost"
            aria-label={`Shapes (${shown.label})`}
            aria-pressed={!!active}
            disabled={disabled}
            className={cn("relative", active && "bg-blue-500/20 text-blue-800 hover:bg-blue-500/20 hover:text-blue-800 dark:text-blue-200")}
          >
            <Preview choice={shown} />
            {/* corner mark: this button opens a menu */}
            <span className="absolute right-1 bottom-1 size-1.5 bg-current [clip-path:polygon(100%_0,100%_100%,0_100%)]" />
          </Button>
        </DropdownMenuTrigger>
      </Hint>
      <DropdownMenuContent side="right" sideOffset={14} align="start" className="grid w-64 grid-cols-2 gap-0.5 p-1">
        {CHOICES.map((choice) => (
          <DropdownMenuItem
            key={choice.key}
            onSelect={() => {
              setLast(choice);
              setCanvasState({ mode: CanvasMode.Inserting, layerType: choice.layerType, shapeKind: choice.kind });
            }}
            className={cn("gap-2", active?.key === choice.key && "bg-accent")}
          >
            <Preview choice={choice} /> {choice.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
