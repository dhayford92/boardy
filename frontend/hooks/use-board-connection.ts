"use client";
/**
 * Owns one board's realtime session: Y.Doc + y-websocket provider + BoardStore + UndoManager.
 *
 * Tickets are single-use, so y-websocket's built-in reconnect (which reuses the URL) is turned
 * off (`shouldReconnect: () => false`). Every (re)connect fetches a fresh ticket first.
 * Permanent close codes stop for good (ADR-013).
 */
import { useEffect, useRef, useState } from "react";
import * as Y from "yjs";
import { WebsocketProvider } from "y-websocket";
import { getRealtimeTicket } from "@/lib/actions/realtime";
import type { BoardRole } from "@/lib/models";
import { BoardStore, LOCAL_ORIGIN, layerOrder, layersMap } from "@/lib/board/store";

export type ConnectionStatus =
  | { kind: "connecting" }
  | { kind: "connected" }
  | { kind: "reconnecting" }
  | { kind: "closed"; reason: string };

const PERMANENT: Record<number, string> = {
  4403: "You no longer have access to this board.",
  4404: "This board was deleted.",
  4413: "A change was too large to sync. Reload the board.",
  4429: "You have too many boards open. Close some tabs and reload.",
};
const MAX_BACKOFF_MS = 10_000;
/** Boardy's server → client event "comments on this board changed" (ADR-018). No payload. */
const MESSAGE_COMMENTS_CHANGED = 100;

export interface BoardConnection {
  doc: Y.Doc;
  store: BoardStore;
  undoManager: Y.UndoManager;
  provider: WebsocketProvider | null;
  status: ConnectionStatus;
  synced: boolean;
  role: BoardRole | null;
}

/** Callers must key the component by board id: one doc per mounted board view. */
/**
 * `onCommentsChanged` runs when the server says comments changed, and after every (re)connect
 * (pings sent while we were offline are lost). Kept in a ref: changing it never reconnects.
 */
export function useBoardConnection(boardId: string, onCommentsChanged?: () => void): BoardConnection {
  const commentsChanged = useRef(onCommentsChanged);
  useEffect(() => {
    commentsChanged.current = onCommentsChanged;
  }, [onCommentsChanged]);

  const [{ doc, store, undoManager }] = useState(() => {
    const d = new Y.Doc();
    return {
      doc: d,
      store: new BoardStore(d),
      undoManager: new Y.UndoManager([layersMap(d), layerOrder(d)], {
        trackedOrigins: new Set([LOCAL_ORIGIN]),
        // Group by gesture, not by time: the canvas calls stopCapturing() at every gesture/action
        // boundary, so a drag with pauses is still exactly one undo step.
        captureTimeout: Number.POSITIVE_INFINITY,
      }),
    };
  });

  const [provider, setProvider] = useState<WebsocketProvider | null>(null);
  const [status, setStatus] = useState<ConnectionStatus>({ kind: "connecting" });
  const [synced, setSynced] = useState(false);
  const [role, setRole] = useState<BoardRole | null>(null);

  useEffect(() => {
    let disposed = false;
    let attempt = 0;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let current: WebsocketProvider | null = null;

    const retry = () => {
      if (disposed) return;
      setStatus({ kind: "reconnecting" });
      const delay = Math.min(500 * 2 ** attempt++, MAX_BACKOFF_MS);
      retryTimer = setTimeout(connect, delay);
    };

    async function connect() {
      const result = await getRealtimeTicket(boardId);
      if (disposed) return;
      if (result.error !== null) {
        // 401/403/404 from the API won't fix themselves by retrying.
        if (result.status && [401, 403, 404].includes(result.status)) {
          setStatus({ kind: "closed", reason: result.status === 401 ? "Your session expired. Sign in again." : "This board isn't available." });
        } else retry();
        return;
      }
      const { ticket, ws_url, role: ticketRole } = result.data;
      setRole(ticketRole);
      if (!current) {
        current = new WebsocketProvider(ws_url, `${boardId}/ws`, doc, {
          connect: false,
          params: { ticket },
          shouldReconnect: () => false, // a used ticket can't be reused: we reconnect ourselves
          // No BroadcastChannel shortcut between same-browser tabs: everything goes through the
          // server, which stamps verified identity on presence and enforces roles (ADR-013).
          disableBc: true,
        });
        // y-websocket looks handlers up per message type; ours has no payload to read.
        current.messageHandlers[MESSAGE_COMMENTS_CHANGED] = () => commentsChanged.current?.();
        current.on("status", ({ status: s }: { status: string }) => {
          if (s === "connected") {
            attempt = 0;
            setStatus({ kind: "connected" });
            commentsChanged.current?.(); // catch up on anything missed while disconnected
          }
        });
        current.on("sync", (isSynced: boolean) => setSynced(isSynced));
        current.on("closed", ({ code }: { code: number }) => {
          if (disposed) return;
          if (PERMANENT[code]) setStatus({ kind: "closed", reason: PERMANENT[code] });
          else retry(); // 4401 (ticket), network drops, server restarts (1012)
        });
        setProvider(current);
      } else {
        current.params = { ticket };
      }
      current.connect();
    }

    connect();
    return () => {
      disposed = true;
      clearTimeout(retryTimer);
      current?.destroy();
      setProvider(null);
      setSynced(false);
    };
    // The doc/store/undo manager are NOT destroyed here: StrictMode re-runs effects on the same
    // instances. Destroying the provider detaches the doc from the network; the rest is
    // garbage-collected with the component.
  }, [boardId, doc]);

  return { doc, store, undoManager, provider, status, synced, role };
}
