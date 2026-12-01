"use client";
/**
 * Properties panel docked on the right of the canvas (ADR-023), collapsible. It edits a list of
 * sample layers: the selection (changes go to the board) or, with nothing selected, a preview of
 * the active tool's defaults (changes go to the tool, and new layers are created with them).
 * Sections appear only when they apply to something in the list.
 */
import {
  AlignCenterIcon,
  AlignLeftIcon,
  AlignRightIcon,
  BoldIcon,
  BringToFrontIcon,
  ChevronRightIcon,
  ItalicIcon,
  SendToBackIcon,
  SlidersHorizontalIcon,
  Trash2Icon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { PALETTE } from "@/lib/board/geometry";
import { DEFAULT_RADIUS, DEFAULT_STROKE_WIDTH, fontSizeOf } from "@/lib/board/shapes";
import type { StylePatch } from "@/lib/board/mutations";
import { cn } from "@/lib/utils";
import { LayerType, hasText, isShaped, type Layer, type StrokeDash, type TextAlign } from "@/types/canvas";

/** Style changes plus the two fields every layer kind uses differently. */
export type PropertyPatch = StylePatch & { fill?: string; size?: number };

export const PEN_SIZES = [4, 8, 12, 20];
const STROKE_WIDTHS = [1, 2, 4, 8];
const FONT_SIZES: (number | undefined)[] = [undefined, 12, 16, 20, 28, 40, 64];
const DASHES: { value: StrokeDash; label: string; dash?: string }[] = [
  { value: "solid", label: "Solid" },
  { value: "dashed", label: "Dashed", dash: "6 4" },
  { value: "dotted", label: "Dotted", dash: "1.5 3" },
];

interface PropertiesPanelProps {
  title: string; // "Rectangle", "3 items", "Pen tool", ...
  items: Layer[]; // what's being edited (never empty when shown)
  onChange: (patch: PropertyPatch) => void;
  arrange?: { onFront: () => void; onBack: () => void; onDelete: () => void }; // selections only
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
  right: number; // px from the right edge (the comments panel may sit there)
}

export default function PropertiesPanel({ title, items, onChange, arrange, collapsed, onCollapsedChange, right }: PropertiesPanelProps) {
  if (collapsed) {
    return (
      <button
        type="button"
        aria-label="Show properties"
        title="Show properties"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={() => onCollapsedChange(false)}
        style={{ right }}
        className="bg-background absolute top-1/2 flex -translate-y-1/2 flex-col items-center gap-2 rounded-l-md border border-r-0 px-1.5 py-3 shadow-md"
      >
        <SlidersHorizontalIcon className="size-4" />
        <span className="text-xs [writing-mode:vertical-rl]">Properties</span>
      </button>
    );
  }

  const first = items[0];
  const shaped = items.filter(isShaped);
  const texty = items.filter(hasText);
  const rect = items.find((l) => l.type === LayerType.Rectangle);
  const path = items.find((l) => l.type === LayerType.Path);
  const hasFill = items.some((l) => l.type !== LayerType.Image);
  const fillLabel = items.every((l) => l.type === LayerType.Text || l.type === LayerType.Path || l.type === LayerType.Connector)
    ? "Colour"
    : "Fill";
  const fill = first && "fill" in first ? first.fill : undefined;
  const s0 = shaped[0];
  const t0 = texty[0];

  return (
    <aside
      aria-label="Properties"
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      style={{ right }}
      className="bg-background absolute top-16 bottom-2 flex w-60 flex-col rounded-md border shadow-md select-none"
    >
      <div className="flex items-center gap-1 border-b py-1.5 pr-1 pl-3">
        <SlidersHorizontalIcon className="text-muted-foreground size-4" />
        <p className="flex-1 truncate text-sm font-medium">{title}</p>
        <Button variant="ghost" size="icon" className="size-7" aria-label="Collapse properties" title="Collapse" onClick={() => onCollapsedChange(true)}>
          <ChevronRightIcon />
        </Button>
      </div>
      <div className="flex-1 space-y-4 overflow-y-auto p-3 text-sm">
        {hasFill && (
          <Section label={fillLabel}>
            <Swatches value={fill} onPick={(c) => c && onChange({ fill: c })} />
            {s0 && (
              <Row label="Opacity">
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  aria-label="Fill opacity"
                  value={Math.round((s0.fill_opacity ?? 1) * 100)}
                  onChange={(e) => {
                    const v = Number(e.target.value) / 100;
                    onChange({ fill_opacity: v >= 1 ? undefined : v });
                  }}
                  className="w-full accent-blue-600"
                />
                <span className="text-muted-foreground w-9 text-right text-xs tabular-nums">{Math.round((s0.fill_opacity ?? 1) * 100)}%</span>
              </Row>
            )}
          </Section>
        )}

        {s0 && (
          <Section label="Border">
            <Swatches value={s0.stroke ?? null} allowNone onPick={(c) => onChange({ stroke: c ?? undefined })} />
            {s0.stroke && (
              <>
                <Row label="Width">
                  <Segmented
                    label="Border width"
                    options={STROKE_WIDTHS.map((w) => ({ value: w, label: `${w}` }))}
                    value={s0.stroke_width ?? DEFAULT_STROKE_WIDTH}
                    onPick={(w) => onChange({ stroke_width: w === DEFAULT_STROKE_WIDTH ? undefined : w })}
                  />
                </Row>
                <Row label="Style">
                  <Segmented
                    label="Border style"
                    options={DASHES.map((d) => ({
                      value: d.value,
                      label: (
                        <svg width="24" height="8" aria-hidden>
                          <line x1="1" y1="4" x2="23" y2="4" stroke="currentColor" strokeWidth="2" strokeDasharray={d.dash} />
                        </svg>
                      ),
                      title: d.label,
                    }))}
                    value={s0.stroke_dash ?? "solid"}
                    onPick={(d) => onChange({ stroke_dash: d === "solid" ? undefined : d })}
                  />
                </Row>
              </>
            )}
          </Section>
        )}

        {rect && rect.type === LayerType.Rectangle && (
          <Section label="Corners">
            <Row label="Radius">
              <input
                type="range"
                min={0}
                max={80}
                aria-label="Corner radius"
                value={rect.radius ?? DEFAULT_RADIUS}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  onChange({ radius: v === DEFAULT_RADIUS ? undefined : v });
                }}
                className="w-full accent-blue-600"
              />
              <span className="text-muted-foreground w-9 text-right text-xs tabular-nums">{rect.radius ?? DEFAULT_RADIUS}</span>
            </Row>
          </Section>
        )}

        {t0 && (
          <Section label="Text">
            <Row label="Size">
              <select
                aria-label="Font size"
                className="bg-background h-8 w-full rounded-md border px-2 text-sm"
                value={"font_size" in t0 && t0.font_size ? String(t0.font_size) : ""}
                onChange={(e) => onChange({ font_size: e.target.value ? Number(e.target.value) : undefined })}
              >
                {FONT_SIZES.map((s) => (
                  <option key={s ?? "auto"} value={s ?? ""}>
                    {s ? `${s}px` : `Auto (${Math.round(fontSizeOf(t0))}px)`}
                  </option>
                ))}
              </select>
            </Row>
            <div className="flex gap-1">
              <Toggle label="Bold" active={!!t0.bold} onClick={() => onChange({ bold: t0.bold ? undefined : true })}>
                <BoldIcon />
              </Toggle>
              <Toggle label="Italic" active={!!t0.italic} onClick={() => onChange({ italic: t0.italic ? undefined : true })}>
                <ItalicIcon />
              </Toggle>
              <span className="mx-1 w-px self-stretch bg-neutral-200 dark:bg-neutral-700" />
              {(
                [
                  ["left", AlignLeftIcon, "Align left"],
                  ["center", AlignCenterIcon, "Align centre"],
                  ["right", AlignRightIcon, "Align right"],
                ] as const
              ).map(([value, Icon, label]) => (
                <Toggle
                  key={value}
                  label={label}
                  active={(t0.align ?? "center") === value}
                  onClick={() => onChange({ align: value === "center" ? undefined : (value as TextAlign) })}
                >
                  <Icon />
                </Toggle>
              ))}
            </div>
            {t0.type !== LayerType.Text && (
              <Row label="Colour" stacked>
                <Swatches value={t0.text_color ?? null} allowNone noneLabel="Automatic" onPick={(c) => onChange({ text_color: c ?? undefined })} />
              </Row>
            )}
          </Section>
        )}

        {path && path.type === LayerType.Path && (
          <Section label="Pen">
            <Row label="Thickness">
              <Segmented
                label="Pen thickness"
                options={PEN_SIZES.map((v) => ({ value: v, label: `${v}` }))}
                value={path.size ?? 12}
                onPick={(v) => onChange({ size: v })}
              />
            </Row>
          </Section>
        )}

        {arrange && (
          <Section label="Arrange">
            <div className="flex gap-1">
              <Button variant="outline" size="sm" className="flex-1" onClick={arrange.onFront}>
                <BringToFrontIcon /> Front
              </Button>
              <Button variant="outline" size="sm" className="flex-1" onClick={arrange.onBack}>
                <SendToBackIcon /> Back
              </Button>
              <Button variant="outline" size="icon" className="size-8" aria-label="Delete selection" title="Delete" onClick={arrange.onDelete}>
                <Trash2Icon />
              </Button>
            </div>
          </Section>
        )}
      </div>
    </aside>
  );
}

function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2" aria-label={label}>
      <h3 className="text-muted-foreground text-xs font-medium tracking-wide uppercase">{label}</h3>
      {children}
    </section>
  );
}

function Row({ label, stacked, children }: { label: string; stacked?: boolean; children: React.ReactNode }) {
  return (
    <div className={cn(stacked ? "space-y-1.5" : "flex items-center gap-2")}>
      <span className={cn("text-muted-foreground text-xs", !stacked && "w-16 shrink-0")}>{label}</span>
      {children}
    </div>
  );
}

/** Palette + custom colour (+ optional "none"). `value` null = none/automatic. */
function Swatches({
  value,
  onPick,
  allowNone,
  noneLabel = "None",
}: {
  value: string | null | undefined;
  onPick: (color: string | null) => void;
  allowNone?: boolean;
  noneLabel?: string;
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {allowNone && (
        <button
          type="button"
          aria-label={noneLabel}
          title={noneLabel}
          aria-pressed={value === null}
          onClick={() => onPick(null)}
          className={cn(
            "relative size-6 overflow-hidden rounded-md border border-neutral-300 bg-white",
            value === null && "ring-2 ring-blue-600 ring-offset-1",
          )}
        >
          <span className="absolute top-1/2 left-1/2 h-px w-8 -translate-x-1/2 -translate-y-1/2 -rotate-45 bg-red-500" />
        </button>
      )}
      {PALETTE.map((color) => (
        <button
          key={color}
          type="button"
          aria-label={`Colour ${color}`}
          aria-pressed={value === color}
          onClick={() => onPick(color)}
          className={cn("size-6 rounded-md border border-neutral-300", value === color && "ring-2 ring-blue-600 ring-offset-1")}
          style={{ background: color }}
        />
      ))}
      <label
        title="Custom colour"
        className={cn(
          "relative size-6 cursor-pointer overflow-hidden rounded-md border border-neutral-300",
          value && !PALETTE.includes(value) && "ring-2 ring-blue-600 ring-offset-1",
        )}
        style={{ background: "conic-gradient(red, yellow, lime, cyan, blue, magenta, red)" }}
      >
        <input
          type="color"
          aria-label="Custom colour"
          className="absolute inset-0 cursor-pointer opacity-0"
          value={value && /^#[0-9a-f]{6}$/i.test(value) ? value : "#000000"}
          onChange={(e) => onPick(e.target.value)}
        />
      </label>
    </div>
  );
}

function Segmented<T extends string | number>({
  label,
  options,
  value,
  onPick,
}: {
  label: string;
  options: { value: T; label: React.ReactNode; title?: string }[];
  value: T;
  onPick: (value: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="bg-muted flex flex-1 gap-0.5 rounded-md p-0.5">
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          title={o.title}
          onClick={() => onPick(o.value)}
          className={cn(
            "flex h-7 flex-1 items-center justify-center rounded text-xs",
            o.value === value ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Toggle({ label, active, onClick, children }: { label: string; active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label={label}
      title={label}
      aria-pressed={active}
      onClick={onClick}
      className={cn("size-8", active && "bg-blue-500/15 text-blue-700 dark:text-blue-300")}
    >
      {children}
    </Button>
  );
}
