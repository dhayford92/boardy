"use client";
import { useRouter } from "next/navigation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { PlusIcon } from "lucide-react";
import { createBoard } from "@/lib/actions/boards";
import { queryKeys } from "@/lib/constants/query-keys";
import { cn } from "@/lib/utils";

/** Creates an "Untitled" board and opens it. */
export function useCreateBoard(workspaceId: string) {
  const router = useRouter();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => createBoard({ workspace_id: workspaceId, title: "Untitled" }),
    onSuccess: async (result) => {
      if (result.error !== null) {
        toast.error(result.error);
        return;
      }
      await queryClient.invalidateQueries({ queryKey: queryKeys.boards.list() });
      router.push(`/board/${result.data.id}`);
    },
  });
}

export default function NewBoardTile({ workspaceId, disabled }: { workspaceId: string; disabled?: boolean }) {
  const create = useCreateBoard(workspaceId);
  const busy = disabled || create.isPending;
  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => create.mutate()}
      className={cn(
        "bg-primary flex aspect-[100/127] flex-col items-center justify-center gap-1 rounded-lg text-white transition hover:bg-blue-800",
        busy && "cursor-not-allowed opacity-75 hover:bg-primary",
      )}
    >
      <PlusIcon className="size-12 stroke-1" />
      <span className="text-sm font-light">{create.isPending ? "Creating..." : "New board"}</span>
    </button>
  );
}
