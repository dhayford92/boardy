/**
 * Canvas types. The shared board lives in a Yjs doc (docs/ARCHITECTURE.md section 5):
 *   layers:      Y.Map<layerId, Y.Map>   one Y.Map per layer, so concurrent edits to different
 *                                        properties (move vs. recolour) merge instead of clobbering
 *   layer_order: Y.Array<layerId>        z-order, back → front
 * Note/text values and shape labels are Y.Text in the doc since M5d2 (ADR-028; strings before
 * that are upgraded on first edit). The snapshot below sees them as plain strings (toJSON).
 * M3 adds frames, images and connectors (ADR-015).
 * M5a adds the shape library and optional style fields (ADR-023): every field is optional with
 * a default that matches the old look, so documents from before M5a render unchanged.
 */

export enum LayerType {
  Rectangle = "rectangle",
  Ellipse = "ellipse",
  Path = "path",
  Text = "text",
  Note = "note",
  Frame = "frame",
  Image = "image",
  Connector = "connector",
  Shape = "shape", // the shape library (kind below); rectangle/ellipse keep their own types
}

export enum ShapeKind {
  Triangle = "triangle",
  Diamond = "diamond",
  Hexagon = "hexagon",
  Star = "star",
  Parallelogram = "parallelogram",
  Cylinder = "cylinder",
  Arrow = "arrow",
  Speech = "speech",
}

export type StrokeDash = "solid" | "dashed" | "dotted";
export type TextAlign = "left" | "center" | "right";

export interface Point {
  x: number;
  y: number;
}

export interface XYWH {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Arrangement fields any layer may carry (ADR-024). */
interface Arrangeable {
  locked?: boolean; // can be selected (to unlock) but not moved, resized, edited, restyled or deleted
  group_id?: string; // layers sharing one are selected, moved and aligned together
}

interface BaseLayer extends XYWH, Arrangeable {
  fill: string; // hex colour
  rotation?: number; // degrees clockwise around the box centre (x/y/width/height stay unrotated)
}

/** Outline + fill transparency (shapes). Absent = no border, opaque fill. */
export interface ShapeStyle {
  stroke?: string | null; // border colour; null/absent = none
  stroke_width?: number; // px, default 2
  stroke_dash?: StrokeDash; // default solid
  fill_opacity?: number; // 0..1, default 1
}

/** Text styling. Absent = today's look (auto size, regular, centred, automatic colour). */
export interface TextStyle {
  font_size?: number; // px; absent = scales with the box
  bold?: boolean;
  italic?: boolean;
  align?: TextAlign; // default centre
  text_color?: string; // default: readable on the fill (shapes, notes) or the fill (text)
}

export interface RectangleLayer extends BaseLayer, ShapeStyle, TextStyle {
  type: LayerType.Rectangle;
  text?: string; // label inside the shape
  radius?: number; // corner radius, default 6
}
export interface EllipseLayer extends BaseLayer, ShapeStyle, TextStyle {
  type: LayerType.Ellipse;
  text?: string;
}
export interface ShapeLayer extends BaseLayer, ShapeStyle, TextStyle {
  type: LayerType.Shape;
  kind: ShapeKind;
  text?: string;
}
export interface TextLayer extends BaseLayer, TextStyle {
  type: LayerType.Text;
  value: string;
}
export interface NoteLayer extends BaseLayer, TextStyle {
  type: LayerType.Note;
  value: string;
}
export interface PathLayer extends BaseLayer {
  type: LayerType.Path;
  points: number[][]; // [x, y, pressure] relative to (x, y)
  size?: number; // pen thickness, default 12
}

export interface FrameLayer extends BaseLayer {
  type: LayerType.Frame;
  title: string;
}
export interface ImageLayer extends BaseLayer {
  type: LayerType.Image;
  asset_id: string; // served via /assets/{id} (short-lived presigned redirect)
}
export type ConnectorRoute = "straight" | "elbow" | "curved";
export type ConnectorCap = "none" | "arrow" | "dot";

/** Connector line style (ADR-026). Absent = the pre-M5c look: straight, 2 px, solid, end arrow. */
export interface ConnectorStyle {
  route?: ConnectorRoute; // default straight
  stroke_width?: number; // default 2
  stroke_dash?: StrokeDash; // default solid
  start_cap?: ConnectorCap; // default none
  end_cap?: ConnectorCap; // default arrow
}

/** Arrow between two layers. No own geometry: drawn between the endpoints' current bounds. */
export interface ConnectorLayer extends Arrangeable, ConnectorStyle {
  type: LayerType.Connector;
  from_id: string;
  to_id: string;
  fill: string; // stroke colour (named fill so colour tools treat all layers alike)
  label?: string; // one line of text at the middle of the line
}

/** Layers with a box (everything except connectors). */
export type BoxLayer = RectangleLayer | EllipseLayer | ShapeLayer | TextLayer | NoteLayer | PathLayer | FrameLayer | ImageLayer;
/** Shapes that take a border, fill opacity and a text label. */
export type ShapedLayer = RectangleLayer | EllipseLayer | ShapeLayer;
export const isShaped = (layer: Layer | undefined): layer is ShapedLayer =>
  !!layer && (layer.type === LayerType.Rectangle || layer.type === LayerType.Ellipse || layer.type === LayerType.Shape);
/** Layers whose text can be styled. */
export const hasText = (layer: Layer | undefined): layer is ShapedLayer | TextLayer | NoteLayer =>
  isShaped(layer) || layer?.type === LayerType.Text || layer?.type === LayerType.Note;
export type Layer = BoxLayer | ConnectorLayer;

export const isBox = (layer: Layer | undefined): layer is BoxLayer =>
  !!layer && layer.type !== LayerType.Connector;
/** Frames hold other layers by geometry, so they stay axis-aligned. */
export const canRotate = (layer: Layer | undefined): layer is BoxLayer => isBox(layer) && layer.type !== LayerType.Frame;

export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

export enum Side {
  Top = 1,
  Bottom = 2,
  Left = 4,
  Right = 8,
}

export enum CanvasMode {
  None,
  Pressing,
  SelectionNet,
  Translating,
  Inserting,
  Resizing,
  Pencil,
  Connecting,
  Commenting, // click to place a comment pin
  Rotating,
}

export type InsertableLayer = LayerType.Rectangle | LayerType.Ellipse | LayerType.Shape | LayerType.Text | LayerType.Note | LayerType.Frame;

export type CanvasState =
  | { mode: CanvasMode.None }
  | { mode: CanvasMode.Pressing; origin: Point }
  | { mode: CanvasMode.SelectionNet; origin: Point; current: Point }
  // ids incl. frame contents. Moves are tracked from `origin` so snapping (ADR-025) can adjust the
  // total offset; `applied` is the offset already written to the doc, `start` the initial bounds.
  | { mode: CanvasMode.Translating; origin: Point; applied: Point; ids: string[]; start: XYWH | null }
  | { mode: CanvasMode.Inserting; layerType: InsertableLayer; shapeKind?: ShapeKind }
  | { mode: CanvasMode.Resizing; initialBounds: XYWH; corner: Side; initialPoints?: number[][]; rotation?: number }
  | { mode: CanvasMode.Rotating; id: string; center: Point }
  | { mode: CanvasMode.Pencil }
  | { mode: CanvasMode.Connecting; fromId: string | null; current: Point | null }
  | { mode: CanvasMode.Commenting };

/** Ephemeral per-user state shared through Yjs awareness. `user.id/name` are set by the server. */
export interface Presence {
  user?: { id?: string; name?: string; color?: string };
  cursor: Point | null;
  selection: string[];
  viewport?: XYWH; // canvas-space area on their screen, for follow mode (ADR-027)
}
