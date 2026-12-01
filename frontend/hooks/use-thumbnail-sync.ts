"use client";
/**
 * Keeps a board's preview fresh while an editor works on it (ADR-015).
 *
 * Only this client's own changes (`transaction.local`: edits and undo/redo, never the initial
 * sync or a peer's edits) mark the preview dirty, so viewers and idle tabs never upload and
 * each co-editor only publishes after doing something. A dirty preview is uploaded at most
 * once per interval, when the tab is hidden, and when the board view unmounts.
 * A board that has content but no preview yet (e.g. just made from a template) starts dirty.
 */
import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type * as Y from "yjs";
import type { BoardStore } from "@/lib/board/store";
import { publishThumbnail } from "@/lib/board/thumbnail";
import { queryKeys } from "@/lib/constants/query-keys";

const INTERVAL_MS = 60_000;

export function useThumbnailSync(boardId: string, doc: Y.Doc, store: BoardStore, enabled: boolean, hasPreview = true): void {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!enabled) return;
    let dirty = !hasPreview && store.order.length > 0;
    let running = false;

    const onTransaction = (tr: Y.Transaction) => {
      if (tr.local && tr.changed.size > 0) dirty = true;
    };
    const flush = () => {
      if (!dirty || running) return;
      dirty = false;
      running = true;
      publishThumbnail(boardId, store.order, store.layers)
        .then((published) => {
          // The dashboard usually fetched its list before this (unmount) upload finished.
          if (published) {
            void queryClient.invalidateQueries({ queryKey: queryKeys.boards.list() });
            void queryClient.invalidateQueries({ queryKey: queryKeys.boards.shared() });
          }
        })
        .catch((err: unknown) => {
          dirty = true; // try again on the next tick
          console.warn("[boardy] thumbnail upload failed", err);
        })
        .finally(() => {
          running = false;
        });
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };

    doc.on("afterTransaction", onTransaction);
    document.addEventListener("visibilitychange", onVisibility);
    const timer = setInterval(flush, INTERVAL_MS);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      doc.off("afterTransaction", onTransaction);
      flush(); // leaving the board: the promise outlives the component
    };
  }, [boardId, doc, store, enabled, hasPreview, queryClient]);
}
