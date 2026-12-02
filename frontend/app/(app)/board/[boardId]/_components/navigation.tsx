"use client";
/**
 * Bottom-left navigation (M5c, ADR-025): zoom out / level / in, fit, grid + snap toggles and an
 * optional minimap. It sits right of the tool column so it never overlaps the toolbar.
 */
import { memo, useMemo, useRef } from "react";
import { Grid3x3Icon, KeyboardIcon, MagnetIcon, MapIcon, MaximizeIcon, MinusIcon, PlusIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Hint } from "@/components/ui/hint";
import { Separator } from "@/components/ui/separator";
import { boundsOf, rotatedBounds } from "@/lib/board/geometry";
import { visibleRect } from "@/lib/board/camera";
import { LayerType, isBox, type Camera, type Layer, type Point, type XYWH } from "@/types/canvas";
import ToolButton from "./tool-button";

interface NavigationProps {
  camera: Camera;
  viewport: { width: number; height: number };
  layerIds: string[];
  layers: Map<string, Layer>;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onZoomReset: () => void;
  onFit: () => void;
  onCenter: (p: Point) => void; // minimap: put this canvas point at the centre of the screen
  grid: boolean;
  onGrid: (on: boolean) => void;
  snap: boolean;
  onSnap: (on: boolean) => void;
  minimap: boolean;
  onMinimap: (on: boolean) => void;
  onShortcuts: () => void;
}

export default function Navigation(props: NavigationProps) {
  const { camera, grid, snap, minimap } = props;
  return (
    <div className="absolute bottom-2 left-[68px] flex flex-col items-start gap-2">
      {minimap && <Minimap camera={camera} viewport={props.viewport} layerIds={props.layerIds} layers={props.layers} onCenter={props.onCenter} />}
      <div className="bg-background flex items-center gap-0.5 rounded-md p-1 shadow-md" role="toolbar" aria-label="Navigation">
        <ToolButton side="top" label="Zoom out (Ctrl+-)" icon={MinusIcon} onClick={props.onZoomOut} />
        <Hint label="Reset to 100% (Ctrl+0)" side="top" sideOffset={8}>
          <Button variant="ghost" className="w-14 px-0 text-xs tabular-nums" aria-label={`Zoom ${Math.round(camera.zoom * 100)}%, reset to 100%`} onClick={props.onZoomReset}>
            {Math.round(camera.zoom * 100)}%
          </Button>
        </Hint>
        <ToolButton side="top" label="Zoom in (Ctrl+=)" icon={PlusIcon} onClick={props.onZoomIn} />
        <ToolButton side="top" label="Fit to content (Shift+1)" icon={MaximizeIcon} onClick={props.onFit} />
        <Separator orientation="vertical" className="mx-0.5 !h-6" />
        <ToolButton side="top" label={grid ? "Hide grid" : "Show grid"} icon={Grid3x3Icon} isActive={grid} onClick={() => props.onGrid(!grid)} />
        <ToolButton
          side="top"
          label={snap ? "Snap to grid: on (hold Ctrl to skip)" : "Snap to grid: off"}
          icon={MagnetIcon}
          isActive={snap}
          onClick={() => props.onSnap(!snap)}
        />
        <ToolButton side="top" label={minimap ? "Hide minimap" : "Show minimap"} icon={MapIcon} isActive={minimap} onClick={() => props.onMinimap(!minimap)} />
        <ToolButton side="top" label="Keyboard shortcuts (?)" icon={KeyboardIcon} onClick={props.onShortcuts} />
      </div>
    </div>
  );
}

const MAP_W = 200;
const MAP_H = 140;

/** Overview of the whole board plus the visible area; click or drag to move there. */
function Minimap({ camera, viewport, layerIds, layers, onCenter }: Pick<NavigationProps, "camera" | "viewport" | "layerIds" | "layers" | "onCenter">) {
  const ref = useRef<SVGSVGElement>(null);
  const dragging = useRef(false);
  const content = useMemo(() => boundsOf(layerIds.flatMap((id) => {
    const l = layers.get(id);
    return isBox(l) ? [rotatedBounds(l)] : [];
  })), [layerIds, layers]);
  const view = visibleRect(camera, viewport);
  const world = boundsOf(content ? [content, view] : [view])!;
  const pad = Math.max(world.width, world.height) * 0.05;
  const scale = Math.min(MAP_W / (world.width + pad * 2), MAP_H / (world.height + pad * 2));
  // Centre the world in the map.
  const ox = (MAP_W - world.width * scale) / 2 - world.x * scale;
  const oy = (MAP_H - world.height * scale) / 2 - world.y * scale;

  const toCanvas = (e: React.PointerEvent): Point => {
    const r = ref.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left - ox) / scale, y: (e.clientY - r.top - oy) / scale };
  };

  return (
    <svg
      ref={ref}
      width={MAP_W}
      height={MAP_H}
      className="bg-background cursor-pointer rounded-md border shadow-md"
      role="img"
      aria-label="Minimap: click or drag to move around the board"
      onPointerDown={(e) => {
        e.stopPropagation();
        ref.current?.setPointerCapture(e.pointerId);
        dragging.current = true;
        onCenter(toCanvas(e));
      }}
      onPointerMove={(e) => dragging.current && onCenter(toCanvas(e))}
      onPointerUp={() => (dragging.current = false)}
    >
      <g transform={`translate(${ox} ${oy}) scale(${scale})`}>
        <MinimapLayers layerIds={layerIds} layers={layers} />
        <rect
          x={view.x}
          y={view.y}
          width={view.width}
          height={view.height}
          className="fill-blue-500/10 stroke-blue-500"
          strokeWidth={1.5}
          vectorEffect="non-scaling-stroke"
        />
      </g>
    </svg>
  );
}

/** The layers as plain boxes; memoised so panning only moves the viewport rectangle. */
const MinimapLayers = memo(function MinimapLayers({ layerIds, layers }: { layerIds: string[]; layers: Map<string, Layer> }) {
  return (
    <>
      {layerIds.map((id) => {
        const l = layers.get(id);
        if (!isBox(l)) return null;
        const b: XYWH = rotatedBounds(l);
        const frame = l.type === LayerType.Frame;
        return (
          <rect
            key={id}
            {...b}
            fill={frame ? "none" : l.fill}
            fillOpacity={l.type === LayerType.Path ? 0.4 : 0.9}
            className={frame || l.fill.toLowerCase() === "#ffffff" ? "stroke-neutral-400" : undefined}
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
          />
        );
      })}
    </>
  );
});
