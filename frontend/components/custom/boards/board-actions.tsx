"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CopyIcon, LayoutTemplateIcon, Link2Icon, PencilIcon, TrashIcon } from "lucide-react";
import SaveTemplateDialog from "@/components/custom/templates/save-template-dialog";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { deleteBoard, duplicateBoard } from "@/lib/actions/boards";
import { queryKeys } from "@/lib/constants/query-keys";
import { useRenameBoard } from "@/providers/rename-board-provider";

interface BoardActionsProps {
  children: React.ReactNode; // the trigger
  board: { id: string; title: string };
  canManage: boolean; // creator or workspace admin: may delete
  canDuplicate?: boolean; // workspace members only (guests can't copy a board out)
  canRename?: boolean; // editors
  side?: "top" | "right" | "bottom" | "left";
  sideOffset?: number;
  onDeleted?: () => void;
}

export default function BoardActions({ children, board, canManage, canDuplicate = true, canRename = true, side, sideOffset, onDeleted }: BoardActionsProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const openRename = useRenameBoard();
  const [confirming, setConfirming] = useState(false);
  const [savingTemplate, setSavingTemplate] = useState(false);

  const remove = useMutation({
    mutationFn: () => deleteBoard(board.id),
    onSuccess: async (result) => {
      if (result.error !== null) {
        toast.error(result.error);
        return;
      }
      await queryClient.invalidateQueries({ queryKey: queryKeys.boards.list() });
      setConfirming(false);
      toast.success("Board deleted");
      onDeleted?.();
    },
  });

  const duplicate = useMutation({
    mutationFn: () => duplicateBoard(board.id),
    onSuccess: async (result) => {
      if (result.error !== null) {
        toast.error(result.error);
        return;
      }
      await queryClient.invalidateQueries({ queryKey: queryKeys.boards.list() });
      toast.success("Board duplicated");
      router.push(`/board/${result.data.id}`);
    },
  });

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/board/${board.id}`);
      toast.success("Link copied");
    } catch {
      toast.error("Couldn't copy the link");
    }
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
        {/* Cards are links: keep menu clicks from navigating. */}
        <DropdownMenuContent className="w-56" side={side} sideOffset={sideOffset} onClick={(e) => e.stopPropagation()}>
          {canRename && (
            <DropdownMenuItem onSelect={() => openRename(board)}>
              <PencilIcon /> Rename
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onSelect={copyLink}>
            <Link2Icon /> Copy board link
          </DropdownMenuItem>
          {canDuplicate && (
            <DropdownMenuItem disabled={duplicate.isPending} onSelect={() => duplicate.mutate()}>
              <CopyIcon /> Duplicate
            </DropdownMenuItem>
          )}
          {canDuplicate && canRename && (
            // Editors who are workspace members (the API enforces the same rule).
            <DropdownMenuItem onSelect={() => setSavingTemplate(true)}>
              <LayoutTemplateIcon /> Save as template
            </DropdownMenuItem>
          )}
          {canManage && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={() => setConfirming(true)}>
                <TrashIcon /> Delete
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {savingTemplate && <SaveTemplateDialog board={board} onClose={() => setSavingTemplate(false)} />}
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Delete "${board.title}"?`}
        description="The board will be removed for everyone in the workspace."
        confirmLabel="Delete board"
        destructive
        pending={remove.isPending}
        onConfirm={() => remove.mutate()}
      />
    </>
  );
}
