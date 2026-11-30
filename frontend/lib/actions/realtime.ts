"use server";
import apiFetch from "@/hooks/apiFetch";
import { buildUrl } from "@/lib/constants/api-urls";
import type { BoardRole } from "@/lib/models";
import { run } from "./types";

export interface RealtimeTicket {
  ticket: string;
  expires_in: number;
  role: BoardRole;
  ws_url: string; // connect to `${ws_url}/${boardId}/ws?ticket=...`
}

/** Short-lived, single-use WS ticket. The session JWT never reaches the browser. */
export async function getRealtimeTicket(boardId: string) {
  return run(() =>
    apiFetch<RealtimeTicket>({
      method: "POST",
      url: buildUrl(`/client/boards/${encodeURIComponent(boardId)}/realtime-ticket`, "core"),
      autoAuth: true,
    }),
  );
}
