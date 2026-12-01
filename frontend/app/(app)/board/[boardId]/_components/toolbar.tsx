"use client";
import {
  FrameIcon,
  ImageIcon,
  LoaderIcon,
  MessageSquarePlusIcon,
  MousePointer2Icon,
  MoveUpRightIcon,
  PencilIcon,
  Redo2Icon,
  StickyNoteIcon,
  TypeIcon,
  Undo2Icon,
} from "lucide-react";
import { CanvasMode, LayerType, type CanvasState, type InsertableLayer } from "@/types/canvas";
import ShapeTool from "./shape-tool";
import ToolButton from "./tool-button";

interface ToolbarProps {
  canvasState: CanvasState;
  setCanvasState: (state: CanvasState) => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  readOnly?: boolean;
  canComment?: boolean; // editors and commenters
  uploading?: boolean;
  onImage: () => void;
}

// Rectangle and ellipse live behind one "Shapes" button (shape-tool.tsx).
const INSERT_TOOLS: { label: string; icon: typeof TypeIcon; type: InsertableLayer }[] = [
  { label: "Text", icon: TypeIcon, type: LayerType.Text },
  { label: "Sticky note", icon: StickyNoteIcon, type: LayerType.Note },
  { label: "Frame", icon: FrameIcon, type: LayerType.Frame },
];

const SELECT_MODES = new Set([CanvasMode.None, CanvasMode.Translating, CanvasMode.SelectionNet, CanvasMode.Pressing, CanvasMode.Resizing]);

export default function Toolbar({ canvasState, setCanvasState, undo, redo, canUndo, canRedo, readOnly = false, canComment = false, uploading = false, onImage }: ToolbarProps) {
  return (
    <div className="absolute top-1/2 left-2 flex -translate-y-1/2 flex-col gap-y-4">
      <div className="bg-background flex flex-col items-center gap-y-1 rounded-md p-1.5 shadow-md">
        <ToolButton
          label="Select"
          icon={MousePointer2Icon}
          onClick={() => setCanvasState({ mode: CanvasMode.None })}
          isActive={SELECT_MODES.has(canvasState.mode)}
        />
        {INSERT_TOOLS.map(({ label, icon, type }) => (
          <ToolButton
            key={type}
            label={label}
            icon={icon}
            isDisabled={readOnly}
            onClick={() => setCanvasState({ mode: CanvasMode.Inserting, layerType: type })}
            isActive={canvasState.mode === CanvasMode.Inserting && canvasState.layerType === type}
          />
        ))}
        <ShapeTool canvasState={canvasState} setCanvasState={setCanvasState} disabled={readOnly} />
        <ToolButton
          label="Pen"
          icon={PencilIcon}
          isDisabled={readOnly}
          onClick={() => setCanvasState({ mode: CanvasMode.Pencil })}
          isActive={canvasState.mode === CanvasMode.Pencil}
        />
        <ToolButton
          label="Connector"
          icon={MoveUpRightIcon}
          isDisabled={readOnly}
          onClick={() => setCanvasState({ mode: CanvasMode.Connecting, fromId: null, current: null })}
          isActive={canvasState.mode === CanvasMode.Connecting}
        />
        <ToolButton
          label={uploading ? "Uploading image…" : "Image"}
          icon={uploading ? LoaderIcon : ImageIcon}
          isDisabled={readOnly || uploading}
          onClick={onImage}
        />
        <ToolButton
          label="Comment"
          icon={MessageSquarePlusIcon}
          isDisabled={!canComment}
          onClick={() => setCanvasState({ mode: CanvasMode.Commenting })}
          isActive={canvasState.mode === CanvasMode.Commenting}
        />
      </div>
      <div className="bg-background flex flex-col items-center rounded-md p-1.5 shadow-md">
        <ToolButton label="Undo (Ctrl+Z)" icon={Undo2Icon} onClick={undo} isDisabled={!canUndo} />
        <ToolButton label="Redo (Ctrl+Shift+Z)" icon={Redo2Icon} onClick={redo} isDisabled={!canRedo} />
      </div>
    </div>
  );
}

export function ToolbarSkeleton() {
  return <div className="bg-background absolute top-1/2 left-2 h-[440px] w-[52px] -translate-y-1/2 rounded-md shadow-md" />;
}
