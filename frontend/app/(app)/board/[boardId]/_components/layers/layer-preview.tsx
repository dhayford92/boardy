"use client";
import { memo, useCallback, useEffect, useRef } from "react";
import { getStroke } from "perfect-freehand";
import { useLayer } from "@/hooks/use-board-store";
import { LABEL_FONT_SIZE, LABEL_HEIGHT, LABEL_MAX_LENGTH, capMarker, connectorGeometry } from "@/lib/board/connector";
import { svgPathFromStroke } from "@/lib/board/geometry";
import { DEFAULT_RADIUS, alignOf, fontSizeOf, shapePaint, shapePath, textBox, textColorOf } from "@/lib/board/shapes";
import type { BoardStore } from "@/lib/board/store";
import { caretOffset, readText, setCaret, transformOffset } from "@/lib/board/text";
import { LayerType, isBox, type ConnectorLayer, type Layer, type ShapedLayer, type XYWH } from "@/types/canvas";

interface LayerPreviewProps {
  id: string;
  store: BoardStore;
  outline?: string; // a peer's colour when they have it selected
  editing: boolean;
  selected: boolean; // connectors draw thicker when selected (boxes get the selection box)
  onPointerDown: (e: React.PointerEvent, id: string) => void;
  /** `prev` is set for collaborative (Y.Text) fields: the edit is applied as a diff. */
  onTextChange: (id: string, value: string, prev?: string) => void;
  onEditEnd: () => void;
}

/** One layer. memo + per-id store subscription: only changed layers re-render. */
export const LayerPreview = memo(function LayerPreview({ id, store, outline, editing, selected, onPointerDown, onTextChange, onEditEnd }: LayerPreviewProps) {
  const layer = useLayer(store, id);
  if (!layer) return null;
  const common = {
    onPointerDown: (e: React.PointerEvent) => onPointerDown(e, id),
    style: outline ? { outline: `2px solid ${outline}`, outlineOffset: 2 } : undefined,
  };

  const content = (() => {
  switch (layer.type) {
    case LayerType.Rectangle:
    case LayerType.Ellipse:
    case LayerType.Shape:
      return <ShapedShape layer={layer} editing={editing} common={common} onChange={(v, prev) => onTextChange(id, v, prev)} onEditEnd={onEditEnd} />;
    case LayerType.Path:
      return <PathShape layer={layer} {...common} />;
    case LayerType.Text:
    case LayerType.Note:
      return <TextShape layer={layer} editing={editing} common={common} onChange={(v, prev) => onTextChange(id, v, prev)} onEditEnd={onEditEnd} />;
    case LayerType.Frame:
      return (
        <g {...common}>
          <rect x={layer.x} y={layer.y} width={layer.width} height={layer.height} rx={4} fill={layer.fill} stroke="#a3a3a3" strokeWidth={1} />
          <EditableLabel
            x={layer.x}
            y={layer.y - 26}
            width={layer.width}
            value={layer.title}
            editing={editing}
            onChange={(v) => onTextChange(id, v)}
            onEditEnd={onEditEnd}
          />
        </g>
      );
    case LayerType.Image:
      return (
        <image
          {...common}
          href={`/assets/${layer.asset_id}`}
          x={layer.x}
          y={layer.y}
          width={layer.width}
          height={layer.height}
          preserveAspectRatio="none"
        />
      );
    case LayerType.Connector:
      return (
        <ConnectorShape
          id={id}
          layer={layer}
          store={store}
          selected={selected}
          editing={editing}
          common={common}
          onChange={(v) => onTextChange(id, v)}
          onEditEnd={onEditEnd}
        />
      );
  }
  })();
  // Boxes are stored unrotated; rotation turns them around their centre (ADR-024).
  if (isBox(layer) && layer.rotation)
    return <g transform={`rotate(${layer.rotation} ${layer.x + layer.width / 2} ${layer.y + layer.height / 2})`}>{content}</g>;
  return content;
});

/** Line between the current bounds of two layers (styles ADR-026); redraws when either end moves. */
function ConnectorShape({
  id,
  layer,
  store,
  selected,
  editing,
  common,
  onChange,
  onEditEnd,
}: {
  id: string;
  layer: ConnectorLayer;
  store: BoardStore;
  selected: boolean;
  editing: boolean;
  common: { onPointerDown: (e: React.PointerEvent) => void; style?: React.CSSProperties };
  onChange: (value: string) => void;
  onEditEnd: () => void;
}) {
  const from = useLayer(store, layer.from_id);
  const to = useLayer(store, layer.to_id);
  if (!isBox(from) || !isBox(to)) return null; // endpoint deleted by someone else, mid-sync
  const g = connectorGeometry(layer, from, to);
  const start = capMarker(g.startCap, g.width);
  const end = capMarker(g.endCap, g.width);
  const startId = `cap-s-${id}`; // unique per connector: no duplicate DOM ids
  const endId = `cap-e-${id}`;
  return (
    <g onPointerDown={common.onPointerDown}>
      <defs>
        {[start && ([startId, start] as const), end && ([endId, end] as const)].map(
          (m) =>
            m && (
              <marker key={m[0]} id={m[0]} viewBox="0 0 10 10" refX={m[1].refX} refY="5" markerUnits="userSpaceOnUse" markerWidth={m[1].size} markerHeight={m[1].size} orient="auto-start-reverse">
                <path d={m[1].path} fill={layer.fill} />
              </marker>
            ),
        )}
      </defs>
      {/* wide transparent stroke = comfortable hit area for a thin line */}
      <path d={g.d} fill="none" stroke="transparent" strokeWidth={Math.max(14, g.width + 10)} />
      <path
        d={g.d}
        fill="none"
        stroke={layer.fill}
        strokeWidth={selected ? g.width + 2 : g.width}
        strokeDasharray={g.dash}
        strokeLinejoin="round"
        markerStart={start ? `url(#${startId})` : undefined}
        markerEnd={end ? `url(#${endId})` : undefined}
        style={common.style}
      />
      {(layer.label || editing) && (
        <ConnectorLabel x={g.mid.x} y={g.mid.y} value={layer.label ?? ""} editing={editing} onChange={onChange} onEditEnd={onEditEnd} />
      )}
    </g>
  );
}

/** One line of text on a pill at the middle of a connector. The wrapper ignores the pointer so
 * only the pill itself is clickable (it selects the connector, like the line). */
function ConnectorLabel({
  x,
  y,
  value,
  editing,
  onChange,
  onEditEnd,
}: {
  x: number;
  y: number;
  value: string;
  editing: boolean;
  onChange: (value: string) => void;
  onEditEnd: () => void;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (ref.current && !editing && ref.current.innerText !== value) ref.current.innerText = value;
  }, [value, editing]);
  useEffect(() => {
    if (editing && ref.current) {
      ref.current.focus();
      document.getSelection()?.selectAllChildren(ref.current);
    }
  }, [editing]);
  const W = 400;
  return (
    <foreignObject x={x - W / 2} y={y - LABEL_HEIGHT / 2} width={W} height={LABEL_HEIGHT} className="overflow-visible">
      <div className="pointer-events-none flex h-full items-center justify-center">
        <span
          ref={ref}
          role="textbox"
          aria-label="Connector label"
          contentEditable={editing}
          suppressContentEditableWarning
          onInput={(e) => {
            const text = e.currentTarget.innerText.replace(/\s+/g, " ");
            onChange(text.slice(0, LABEL_MAX_LENGTH));
          }}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Escape" || e.key === "Enter") {
              e.preventDefault(); // single line
              e.currentTarget.blur();
              onEditEnd();
            }
          }}
          className="pointer-events-auto max-w-full min-w-6 truncate rounded-md border border-neutral-200 bg-white px-2 leading-[22px] text-neutral-800 outline-none"
          style={{ fontSize: LABEL_FONT_SIZE, whiteSpace: "nowrap", cursor: editing ? "text" : "default" }}
        />
      </div>
    </foreignObject>
  );
}

/** Single-line editable label (frame titles). Same caret-safe pattern as TextShape. */
function EditableLabel({
  x,
  y,
  width,
  value,
  editing,
  onChange,
  onEditEnd,
}: {
  x: number;
  y: number;
  width: number;
  value: string;
  editing: boolean;
  onChange: (value: string) => void;
  onEditEnd: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (ref.current && !editing && ref.current.innerText !== value) ref.current.innerText = value;
  }, [value, editing]);
  useEffect(() => {
    if (editing && ref.current) {
      ref.current.focus();
      document.getSelection()?.selectAllChildren(ref.current);
    }
  }, [editing]);
  return (
    <foreignObject x={x} y={y} width={width} height={24}>
      <div
        ref={ref}
        role="textbox"
        aria-label="Frame title"
        contentEditable={editing}
        suppressContentEditableWarning
        onInput={(e) => onChange(e.currentTarget.innerText.replace(/\s+/g, " ").slice(0, 80))}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape" || e.key === "Enter") {
            e.preventDefault(); // single line
            e.currentTarget.blur();
            onEditEnd();
          }
        }}
        className="truncate text-sm font-medium text-neutral-600 outline-none dark:text-neutral-300"
        style={{ whiteSpace: "nowrap", cursor: editing ? "text" : "default" }}
      />
    </foreignObject>
  );
}

function PathShape({ layer, ...rest }: { layer: Extract<Layer, { type: LayerType.Path }> } & React.SVGProps<SVGPathElement>) {
  const d = svgPathFromStroke(getStroke(layer.points, { size: layer.size ?? 12, thinning: 0.5, smoothing: 0.5, streamline: 0.5 }));
  return <path {...rest} d={d} transform={`translate(${layer.x} ${layer.y})`} fill={layer.fill} />;
}

/** A rectangle, ellipse or library shape, with its optional label (ADR-023). */
function ShapedShape({
  layer,
  editing,
  common,
  onChange,
  onEditEnd,
}: {
  layer: ShapedLayer;
  editing: boolean;
  common: { onPointerDown: (e: React.PointerEvent) => void; style?: React.CSSProperties };
  onChange: (value: string, prev: string) => void;
  onEditEnd: () => void;
}) {
  const paint = shapePaint(layer);
  const { x, y, width, height } = layer;
  const label = layer.text ?? "";
  return (
    <g onPointerDown={common.onPointerDown} style={common.style}>
      {layer.type === LayerType.Rectangle ? (
        <rect x={x} y={y} width={width} height={height} rx={Math.min(layer.radius ?? DEFAULT_RADIUS, width / 2, height / 2)} {...paint} />
      ) : layer.type === LayerType.Ellipse ? (
        <ellipse cx={x + width / 2} cy={y + height / 2} rx={width / 2} ry={height / 2} {...paint} />
      ) : (
        <path d={shapePath(layer.kind, layer)} {...paint} />
      )}
      {(label || editing) && (
        <RichText box={textBox(layer)} layer={layer} value={label} editing={editing} ariaLabel="Shape text" onChange={onChange} onEditEnd={onEditEnd} />
      )}
    </g>
  );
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
  onChange: (value: string, prev: string) => void;
  onEditEnd: () => void;
}) {
  const isNote = layer.type === LayerType.Note;
  return (
    <g onPointerDown={common.onPointerDown} style={common.style}>
      {isNote && (
        <rect x={layer.x} y={layer.y} width={layer.width} height={layer.height} rx={6} fill={layer.fill} style={{ filter: "drop-shadow(0 1px 1.5px rgb(0 0 0 / 0.2))" }} />
      )}
      <RichText
        box={layer}
        layer={layer}
        value={layer.value}
        editing={editing}
        ariaLabel={isNote ? "Sticky note text" : "Text"}
        onChange={onChange}
        onEditEnd={onEditEnd}
      />
    </g>
  );
}

/** Editable, styled text in a box (notes, text, shape labels). Rendered as text, never HTML.
 * The text is collaborative (ADR-028): each keystroke is sent as a diff against what this editor
 * last showed (`shown`), and other people's edits are merged into the DOM while typing, with the
 * caret moved past them, so nobody's typing overwrites anyone else's. */
function RichText({
  box,
  layer,
  value,
  editing,
  ariaLabel,
  onChange,
  onEditEnd,
}: {
  box: XYWH;
  layer: Layer & XYWH;
  value: string;
  editing: boolean;
  ariaLabel: string;
  onChange: (value: string, prev: string) => void;
  onEditEnd: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const shown = useRef<string | null>(null); // the text the DOM holds, as last synced
  const composing = useRef(false); // IME composition: rewriting the DOM now would break it
  const latest = useRef(value);
  /** Show `latest` in the DOM, keeping the caret where it was relative to the text. */
  const sync = useCallback(() => {
    const el = ref.current;
    const next = latest.current;
    if (!el || shown.current === next || composing.current) return; // own echo, or mid-IME
    const caret = document.activeElement === el ? caretOffset(el) : null;
    const before = shown.current ?? "";
    el.textContent = next; // a newline stays a text newline (white-space: pre-wrap)
    shown.current = next;
    if (caret !== null) setCaret(el, transformOffset(caret, before, next));
  }, []);
  useEffect(() => {
    latest.current = value;
    sync();
  }, [value, sync]);
  useEffect(() => {
    if (editing && ref.current) {
      ref.current.focus();
      document.getSelection()?.selectAllChildren(ref.current);
      document.getSelection()?.collapseToEnd();
    }
  }, [editing]);
  const align = alignOf(layer);
  const bold = "bold" in layer && layer.bold;
  const italic = "italic" in layer && layer.italic;
  return (
    <foreignObject x={box.x} y={box.y} width={Math.max(1, box.width)} height={Math.max(1, box.height)}>
      <div
        ref={ref}
        role="textbox"
        aria-label={ariaLabel}
        contentEditable={editing ? "plaintext-only" : false}
        suppressContentEditableWarning
        onCompositionStart={() => (composing.current = true)}
        onCompositionEnd={() => {
          composing.current = false;
          sync(); // remote edits held back during composition (the last input came before this)
        }}
        onInput={(e) => {
          const next = readText(e.currentTarget);
          const prev = shown.current ?? "";
          shown.current = next;
          if (next !== prev) onChange(next, prev);
        }}
        onKeyDown={(e) => {
          e.stopPropagation(); // typing must not trigger canvas shortcuts (Delete, Ctrl+Z, ...)
          if (e.key === "Escape") {
            e.currentTarget.blur();
            onEditEnd();
          }
        }}
        className="flex h-full w-full flex-col justify-center p-2 outline-none"
        style={{
          fontSize: fontSizeOf(layer),
          fontWeight: bold ? 700 : 400,
          fontStyle: italic ? "italic" : "normal",
          textAlign: align,
          color: textColorOf(layer),
          cursor: editing ? "text" : "default",
          whiteSpace: "pre-wrap",
          overflowWrap: "anywhere",
          lineHeight: 1.2,
        }}
      />
    </foreignObject>
  );
}
