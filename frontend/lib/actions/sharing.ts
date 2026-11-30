"use server";
import apiFetch from "@/hooks/apiFetch";
import { buildUrl } from "@/lib/constants/api-urls";
import type { Board, BoardDetail, BoardMember, BoardRole, ShareLink, ShareLinkPreview } from "@/lib/models";
import { toPaginated } from "./pagination";
import { run } from "./types";

const enc = encodeURIComponent;
const board = (id: string, rest = "") => buildUrl(`/client/boards/${enc(id)}${rest}`, "core");

export async function listBoardMembers(boardId: string) {
  return run(async () =>
    toPaginated<BoardMember>(await apiFetch({ url: board(boardId, "/members"), params: { limit: 100 }, autoAuth: true }))
      .data,
  );
}

export async function updateBoardMember(boardId: string, userId: string, role: BoardRole) {
  return run(() =>
    apiFetch<{ message: string }>({ method: "PATCH", url: board(boardId, `/members/${enc(userId)}`), data: { role }, autoAuth: true }),
  );
}

export async function removeBoardMember(boardId: string, userId: string) {
  return run(() =>
    apiFetch<{ message: string }>({ method: "DELETE", url: board(boardId, `/members/${enc(userId)}`), autoAuth: true }),
  );
}

export async function listShareLinks(boardId: string) {
  return run(() => apiFetch<ShareLink[]>({ url: board(boardId, "/share-links"), autoAuth: true }));
}

export async function createShareLink(boardId: string, input: { role: BoardRole; expires_in_days: number | null }) {
  return run(() => apiFetch<ShareLink>({ method: "POST", url: board(boardId, "/share-links"), data: input, autoAuth: true }));
}

export async function revokeShareLink(boardId: string, linkId: string) {
  return run(() =>
    apiFetch<{ message: string }>({ method: "DELETE", url: board(boardId, `/share-links/${enc(linkId)}`), autoAuth: true }),
  );
}

export async function previewShareLink(token: string) {
  return run(() => apiFetch<ShareLinkPreview>({ url: buildUrl(`/client/share-links/${enc(token)}`, "core"), autoAuth: true }));
}

export async function joinShareLink(token: string) {
  return run(() =>
    apiFetch<BoardDetail>({ method: "POST", url: buildUrl(`/client/share-links/${enc(token)}/join`, "core"), autoAuth: true }),
  );
}

export async function listSharedWithMe() {
  return run(async () =>
    toPaginated<Board>(await apiFetch({ url: buildUrl("/client/boards/shared-with-me", "core"), params: { limit: 100 }, autoAuth: true }))
      .data,
  );
}
