"use client";
import { useCallback, useState } from "react";
import type { BoardDetail } from "@/lib/models";
import { CanvasMode, type Camera, type CanvasState } from "@/types/canvas";
import Info from "./info";
import Toolbar from "./toolbar";

/**
 * Canvas shell (M1). Layers, presence, and undo/redo arrive in M2 with the Yjs document;
 * until then the toolbar selects tools and the wheel pans an empty canvas.
 */
export default function Canvas({ board }: { board: BoardDetail }) {
  const [canvasState, setCanvasState] = useState<CanvasState>({ mode: CanvasMode.None });
  const [camera, setCamera] = useState<Camera>({ x: 0, y: 0 });

  const onWheel = useCallback((e: React.WheelEvent) => {
    setCamera((c) => ({ x: c.x - e.deltaX, y: c.y - e.deltaY }));
  }, []);

  return (
    <main className="relative h-screen w-full touch-none bg-neutral-100 dark:bg-neutral-900">
      <Info board={board} />
      <Toolbar
        canvasState={canvasState}
        setCanvasState={setCanvasState}
        canUndo={false}
        canRedo={false}
        undo={() => {}}
        redo={() => {}}
      />
      <svg className="h-screen w-screen" onWheel={onWheel} aria-label={`${board.title} canvas`}>
        <g style={{ transform: `translate(${camera.x}px, ${camera.y}px)` }} />
      </svg>
    </main>
  );
}
