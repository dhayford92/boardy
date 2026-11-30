/**
 * BoardStore: an immutable-snapshot view over the Yjs doc for React's useSyncExternalStore.
 * Unchanged layers keep their object identity across updates, so only the layer components
 * whose data actually changed re-render.
 */
import * as Y from "yjs";
import type { Layer } from "@/types/canvas";

export const LOCAL_ORIGIN = Symbol("boardy-local"); // tags our own transactions for undo

export function layersMap(doc: Y.Doc) {
  return doc.getMap<Y.Map<unknown>>("layers");
}
export function layerOrder(doc: Y.Doc) {
  return doc.getArray<string>("layer_order");
}

export class BoardStore {
  layers = new Map<string, Layer>();
  order: string[] = [];
  private listeners = new Set<() => void>();
  private readonly map: Y.Map<Y.Map<unknown>>;
  private readonly array: Y.Array<string>;

  constructor(doc: Y.Doc) {
    this.map = layersMap(doc);
    this.array = layerOrder(doc);
    this.map.forEach((value, id) => this.layers.set(id, value.toJSON() as Layer));
    this.order = this.array.toArray();
    this.map.observeDeep(this.onLayers);
    this.array.observe(this.onOrder);
  }

  destroy() {
    this.map.unobserveDeep(this.onLayers);
    this.array.unobserve(this.onOrder);
    this.listeners.clear();
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private emit() {
    this.listeners.forEach((l) => l());
  }

  private onLayers = (events: Y.YEvent<Y.AbstractType<unknown>>[]) => {
    const touched = new Set<string>();
    for (const event of events) {
      if (event.target === this.map) event.changes.keys.forEach((_, key) => touched.add(key));
      else if (typeof event.path[0] === "string") touched.add(event.path[0]);
    }
    const next = new Map(this.layers);
    touched.forEach((id) => {
      const value = this.map.get(id);
      if (value) next.set(id, value.toJSON() as Layer);
      else next.delete(id);
    });
    this.layers = next;
    this.emit();
  };

  private onOrder = () => {
    this.order = this.array.toArray();
    this.emit();
  };
}
