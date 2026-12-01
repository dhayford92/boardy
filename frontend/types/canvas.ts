/**
 * Canvas types. The shared board lives in a Yjs doc (docs/ARCHITECTURE.md section 5):
 *   layers:      Y.Map<layerId, Y.Map>   one Y.Map per layer, so concurrent edits to different
 *                                        properties (move vs. recolour) merge instead of clobbering
 *   layer_order: Y.Array<layerId>        z-order, back → front
 * Text content is a plain string (last writer wins) in M2; Y.Text is a later upgrade (ADR-014).
 * M3 adds frames, images and connectors (ADR-015).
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
}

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

interface BaseLayer extends XYWH {
  fill: string; // hex colour
}

export interface RectangleLayer extends BaseLayer {
  type: LayerType.Rectangle;
}
export interface EllipseLayer extends BaseLayer {
  type: LayerType.Ellipse;
}
export interface TextLayer extends BaseLayer {
  type: LayerType.Text;
  value: string;
}
export interface NoteLayer extends BaseLayer {
  type: LayerType.Note;
  value: string;
}
export interface PathLayer extends BaseLayer {
  type: LayerType.Path;
  points: number[][]; // [x, y, pressure] relative to (x, y)
}

export interface FrameLayer extends BaseLayer {
  type: LayerType.Frame;
  title: string;
}
export interface ImageLayer extends BaseLayer {
  type: LayerType.Image;
  asset_id: string; // served via /assets/{id} (short-lived presigned redirect)
}
/** Arrow between two layers. No own geometry: drawn between the endpoints' current bounds. */
export interface ConnectorLayer {
  type: LayerType.Connector;
  from_id: string;
  to_id: string;
  fill: string; // stroke colour (named fill so colour tools treat all layers alike)
}

/** Layers with a box (everything except connectors). */
export type BoxLayer = RectangleLayer | EllipseLayer | TextLayer | NoteLayer | PathLayer | FrameLayer | ImageLayer;
export type Layer = BoxLayer | ConnectorLayer;

export const isBox = (layer: Layer | undefined): layer is BoxLayer =>
  !!layer && layer.type !== LayerType.Connector;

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
}

export type InsertableLayer = LayerType.Rectangle | LayerType.Ellipse | LayerType.Text | LayerType.Note | LayerType.Frame;

export type CanvasState =
  | { mode: CanvasMode.None }
  | { mode: CanvasMode.Pressing; origin: Point }
  | { mode: CanvasMode.SelectionNet; origin: Point; current: Point }
  | { mode: CanvasMode.Translating; current: Point; ids: string[] } // ids incl. frame contents
  | { mode: CanvasMode.Inserting; layerType: InsertableLayer }
  | { mode: CanvasMode.Resizing; initialBounds: XYWH; corner: Side; initialPoints?: number[][] }
  | { mode: CanvasMode.Pencil }
  | { mode: CanvasMode.Connecting; fromId: string | null; current: Point | null }
  | { mode: CanvasMode.Commenting };

/** Ephemeral per-user state shared through Yjs awareness. `user.id/name` are set by the server. */
export interface Presence {
  user?: { id?: string; name?: string; color?: string };
  cursor: Point | null;
  selection: string[];
}
