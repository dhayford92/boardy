"use server";
import apiFetch from "@/hooks/apiFetch";
import { buildUrl } from "@/lib/constants/api-urls";
import type { CommentAnchor, CommentThread, ThreadStatus } from "@/lib/models";
import { run } from "./types";

const core = (path: string) => buildUrl(`/client${path}`, "core");
const id = encodeURIComponent;

export async function listThreads(boardId: string, status: ThreadStatus) {
  return run(async () =>
    (
      await apiFetch<{ data: CommentThread[] }>({
        url: core(`/boards/${id(boardId)}/threads`),
        params: { status },
        autoAuth: true,
      })
    ).data,
  );
}

export async function createThread(boardId: string, input: { anchor: CommentAnchor; body: string }) {
  return run(() =>
    apiFetch<CommentThread>({ method: "POST", url: core(`/boards/${id(boardId)}/threads`), data: input, autoAuth: true }),
  );
}

export async function updateThread(threadId: string, input: { resolved?: boolean; anchor?: CommentAnchor }) {
  return run(() => apiFetch<CommentThread>({ method: "PATCH", url: core(`/threads/${id(threadId)}`), data: input, autoAuth: true }));
}

export async function addComment(threadId: string, body: string) {
  return run(() =>
    apiFetch<CommentThread>({ method: "POST", url: core(`/threads/${id(threadId)}/comments`), data: { body }, autoAuth: true }),
  );
}

export async function editComment(commentId: string, body: string) {
  return run(() =>
    apiFetch<CommentThread>({ method: "PATCH", url: core(`/comments/${id(commentId)}`), data: { body }, autoAuth: true }),
  );
}

export async function deleteComment(commentId: string) {
  return run(() => apiFetch<{ message: string }>({ method: "DELETE", url: core(`/comments/${id(commentId)}`), autoAuth: true }));
}
