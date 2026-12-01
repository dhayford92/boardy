"use client";
/**
 * Comment threads for one board (ADR-018). Server state lives in TanStack Query; the board's
 * WebSocket sends a `comments.changed` ping and the canvas calls `refresh()`.
 */
import { useCallback } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { addComment, createThread, deleteComment, editComment, listThreads, updateThread } from "@/lib/actions/comments";
import { unwrap, type ActionResult } from "@/lib/actions/types";
import { queryKeys } from "@/lib/constants/query-keys";
import type { CommentAnchor, ThreadStatus } from "@/lib/models";

export function useThreads(boardId: string, status: ThreadStatus, enabled = true) {
  return useQuery({
    queryKey: queryKeys.comments.threads(boardId, status),
    queryFn: () => unwrap(listThreads(boardId, status)),
    enabled,
  });
}

/** Refetch every thread list of the board (open, resolved, ...). */
export function useRefreshComments(boardId: string) {
  const queryClient = useQueryClient();
  return useCallback(
    () => void queryClient.invalidateQueries({ queryKey: queryKeys.comments.board(boardId) }),
    [queryClient, boardId],
  );
}

/** All comment mutations. Each resolves to true on success; failures show a toast. */
export function useCommentActions(boardId: string) {
  const refresh = useRefreshComments(boardId);
  const mutation = useMutation({
    mutationFn: (call: () => Promise<ActionResult<unknown>>) => call(),
    onSuccess: (result) => {
      if (result.error !== null) toast.error(result.error);
      else refresh();
    },
  });
  const send = async (call: () => Promise<ActionResult<unknown>>) => (await mutation.mutateAsync(call)).error === null;

  return {
    pending: mutation.isPending,
    create: (anchor: CommentAnchor, body: string) => send(() => createThread(boardId, { anchor, body })),
    reply: (threadId: string, body: string) => send(() => addComment(threadId, body)),
    setResolved: (threadId: string, resolved: boolean) => send(() => updateThread(threadId, { resolved })),
    move: (threadId: string, anchor: CommentAnchor) => send(() => updateThread(threadId, { anchor })),
    edit: (commentId: string, body: string) => send(() => editComment(commentId, body)),
    remove: (commentId: string) => send(() => deleteComment(commentId)),
  };
}
