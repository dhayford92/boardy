"use client";
/**
 * Global "rename board" dialog, opened from board cards and the canvas header.
 * Replaces the prototype's Zustand store (conventions: global client state → React Context).
 */
import { createContext, useCallback, useContext, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import InputField from "@/components/custom/common/input-field";
import { updateBoard } from "@/lib/actions/boards";
import { queryKeys } from "@/lib/constants/query-keys";
import { boardTitleSchema, type BoardTitleInput } from "@/lib/schemas/boards";

interface RenameTarget {
  id: string;
  title: string;
}

const RenameBoardContext = createContext<((target: RenameTarget) => void) | null>(null);

export function useRenameBoard() {
  const open = useContext(RenameBoardContext);
  if (!open) throw new Error("useRenameBoard must be used inside <RenameBoardProvider>");
  return open;
}

export function RenameBoardProvider({ children }: { children: React.ReactNode }) {
  const [target, setTarget] = useState<RenameTarget | null>(null);
  const open = useCallback((t: RenameTarget) => setTarget(t), []); // stable for consumers

  return (
    <RenameBoardContext value={open}>
      {children}
      {target && <RenameBoardDialog key={target.id} target={target} onClose={() => setTarget(null)} />}
    </RenameBoardContext>
  );
}

const FORM_ID = "rename-board-form";

function RenameBoardDialog({ target, onClose }: { target: RenameTarget; onClose: () => void }) {
  const queryClient = useQueryClient();
  const form = useForm<BoardTitleInput>({ resolver: zodResolver(boardTitleSchema), defaultValues: { title: target.title } });
  const mutation = useMutation({
    mutationFn: (data: BoardTitleInput) => updateBoard(target.id, data),
    onSuccess: async (result) => {
      if (result.error !== null) {
        toast.error(result.error);
        return;
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.boards.list() }),
        queryClient.invalidateQueries({ queryKey: queryKeys.boards.detail(target.id) }),
      ]);
      toast.success("Board renamed");
      onClose();
    },
  });

  return (
    <Dialog open onOpenChange={(o) => !o && !mutation.isPending && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Rename board</DialogTitle>
          <DialogDescription>Give this board a clear, findable name.</DialogDescription>
        </DialogHeader>
        <form id={FORM_ID} onSubmit={form.handleSubmit((d) => mutation.mutate(d))}>
          <InputField control={form.control} name="title" label="Title" disabled={mutation.isPending} />
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={mutation.isPending}>
            Cancel
          </Button>
          <Button type="submit" form={FORM_ID} disabled={mutation.isPending || !form.formState.isDirty}>
            {mutation.isPending ? "Saving..." : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
