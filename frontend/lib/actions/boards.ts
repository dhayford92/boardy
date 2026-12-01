"use server";
import apiFetch from "@/hooks/apiFetch";
import { API_URLS, buildUrl } from "@/lib/constants/api-urls";
import type { Board, BoardDetail, BoardVisibility } from "@/lib/models";
import { toPaginated } from "./pagination";
import { run } from "./types";

export interface BoardListParams {
  workspace_id: string;
  search?: string;
  favorites?: boolean;
  page?: number;
  limit?: number;
}

export async function listBoards(params: BoardListParams) {
  return run(async () =>
    toPaginated<Board>(
      await apiFetch({
        url: API_URLS.CORE.BOARDS.LIST,
        params: {
          workspace_id: params.workspace_id,
          search: params.search || undefined,
          favorites: params.favorites || undefined,
          page: params.page ?? 1,
          limit: params.limit ?? 100,
        },
        autoAuth: true,
      }),
    ),
  );
}

export async function getBoard(id: string) {
  return run(() => apiFetch<BoardDetail>({ url: API_URLS.CORE.BOARDS.DETAIL(id), autoAuth: true }));
}

export async function createBoard(input: { workspace_id: string; title?: string; template_id?: string }) {
  return run(() => apiFetch<BoardDetail>({ method: "POST", url: API_URLS.CORE.BOARDS.LIST, data: input, autoAuth: true }));
}

export async function updateBoard(id: string, input: { title?: string; visibility?: BoardVisibility }) {
  return run(() =>
    apiFetch<BoardDetail>({ method: "PATCH", url: API_URLS.CORE.BOARDS.DETAIL(id), data: input, autoAuth: true }),
  );
}

export async function deleteBoard(id: string) {
  return run(() =>
    apiFetch<{ message: string }>({ method: "DELETE", url: API_URLS.CORE.BOARDS.DETAIL(id), autoAuth: true }),
  );
}

export async function duplicateBoard(id: string) {
  return run(() =>
    apiFetch<BoardDetail>({ method: "POST", url: API_URLS.CORE.BOARDS.DUPLICATE(id), autoAuth: true }),
  );
}

export async function setFavorite(id: string, favorite: boolean) {
  return run(() =>
    apiFetch<{ message: string }>({
      method: favorite ? "POST" : "DELETE",
      url: API_URLS.CORE.BOARDS.FAVORITE(id),
      autoAuth: true,
    }),
  );
}

export interface ThumbnailUpload {
  thumbnail_id: string;
  upload_url: string; // presigned PUT straight to object storage, PNG only
  upload_headers: Record<string, string>;
  expires_in: number;
  max_bytes: number;
}

export async function createThumbnailUpload(boardId: string) {
  return run(() =>
    apiFetch<ThumbnailUpload>({
      method: "POST",
      url: buildUrl(`/client/boards/${encodeURIComponent(boardId)}/thumbnail`, "core"),
      autoAuth: true,
    }),
  );
}

export async function completeThumbnail(boardId: string, thumbnailId: string) {
  return run(() =>
    apiFetch<{ thumbnail_url: string }>({
      method: "POST",
      url: buildUrl(`/client/boards/${encodeURIComponent(boardId)}/thumbnail/complete`, "core"),
      data: { thumbnail_id: thumbnailId },
      autoAuth: true,
    }),
  );
}
