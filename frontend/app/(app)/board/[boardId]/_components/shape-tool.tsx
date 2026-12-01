"use client";
/** One toolbar button for all basic shapes: opens a menu, then inserts the chosen shape.
 * The button shows the last shape picked. */
import { useState } from "react";
import { CircleIcon, SquareIcon, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Hint } from "@/components/ui/hint";
import { cn } from "@/lib/utils";
import { CanvasMode, LayerType, type CanvasState } from "@/types/canvas";

type ShapeType = LayerType.Rectangle | LayerType.Ellipse;

const SHAPES: { type: ShapeType; label: string; icon: LucideIcon }[] = [
  { type: LayerType.Rectangle, label: "Rectangle", icon: SquareIcon },
  { type: LayerType.Ellipse, label: "Ellipse", icon: CircleIcon },
];

interface ShapeToolProps {
  canvasState: CanvasState;
  setCanvasState: (state: CanvasState) => void;
  disabled?: boolean;
}

export default function ShapeTool({ canvasState, setCanvasState, disabled }: ShapeToolProps) {
  const [last, setLast] = useState<ShapeType>(LayerType.Rectangle);
  const inserting =
    canvasState.mode === CanvasMode.Inserting && SHAPES.some((s) => s.type === canvasState.layerType)
      ? (canvasState.layerType as ShapeType)
      : null;
  const shown = SHAPES.find((s) => s.type === (inserting ?? last))!;

  return (
    <DropdownMenu>
      <Hint label="Shapes" side="right" sideOffset={14}>
        <DropdownMenuTrigger asChild>
          <Button
            size="icon"
            variant="ghost"
            aria-label={`Shapes (${shown.label})`}
            aria-pressed={inserting !== null}
            disabled={disabled}
            className={cn(
              "relative",
              inserting && "bg-blue-500/20 text-blue-800 hover:bg-blue-500/20 hover:text-blue-800 dark:text-blue-200",
            )}
          >
            <shown.icon />
            {/* corner mark: this button opens a menu */}
            <span className="absolute right-1 bottom-1 size-1.5 bg-current [clip-path:polygon(100%_0,100%_100%,0_100%)]" />
          </Button>
        </DropdownMenuTrigger>
      </Hint>
      <DropdownMenuContent side="right" sideOffset={14} align="start" className="min-w-36">
        {SHAPES.map(({ type, label, icon: Icon }) => (
          <DropdownMenuItem
            key={type}
            onSelect={() => {
              setLast(type);
              setCanvasState({ mode: CanvasMode.Inserting, layerType: type });
            }}
            className={cn(inserting === type && "bg-accent")}
          >
            <Icon /> {label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
