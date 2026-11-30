"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import type * as Y from "yjs";
import type { WebsocketProvider } from "y-websocket";
import type { BoardStore } from "@/lib/board/store";
import type { Layer, Presence } from "@/types/canvas";

export function useLayerIds(store: BoardStore): string[] {
  return useSyncExternalStore(store.subscribe, () => store.order, () => store.order);
}

export function useLayer(store: BoardStore, id: string): Layer | undefined {
  return useSyncExternalStore(store.subscribe, () => store.layers.get(id), () => store.layers.get(id));
}

export function useLayers(store: BoardStore): Map<string, Layer> {
  return useSyncExternalStore(store.subscribe, () => store.layers, () => store.layers);
}

export interface Peer extends Presence {
  clientId: number;
}

/** Everyone else's awareness state (cursor, selection, verified user), live. */
export function usePeers(provider: WebsocketProvider | null): Peer[] {
  const [peers, setPeers] = useState<Peer[]>([]);
  useEffect(() => {
    if (!provider) return;
    const awareness = provider.awareness;
    const update = () => {
      const next: Peer[] = [];
      awareness.getStates().forEach((state, clientId) => {
        if (clientId !== awareness.clientID && state && typeof state === "object") {
          next.push({ clientId, cursor: null, selection: [], ...(state as Partial<Presence>) });
        }
      });
      setPeers(next);
    };
    awareness.on("change", update);
    update();
    return () => {
      awareness.off("change", update);
    };
  }, [provider]);
  return peers;
}

export function useUndoState(undoManager: Y.UndoManager) {
  const read = () => ({ canUndo: undoManager.canUndo(), canRedo: undoManager.canRedo() });
  const [state, setState] = useState(read);
  useEffect(() => {
    const update = () => setState({ canUndo: undoManager.canUndo(), canRedo: undoManager.canRedo() });
    undoManager.on("stack-item-added", update);
    undoManager.on("stack-item-popped", update);
    undoManager.on("stack-cleared", update);
    return () => {
      undoManager.off("stack-item-added", update);
      undoManager.off("stack-item-popped", update);
      undoManager.off("stack-cleared", update);
    };
  }, [undoManager]);
  return state;
}
