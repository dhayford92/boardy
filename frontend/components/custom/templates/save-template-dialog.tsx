"use client";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { saveAsTemplate } from "@/lib/actions/templates";
import { queryKeys } from "@/lib/constants/query-keys";

/** Name and save a board as a workspace template (ADR-019). Mount it only while open. */
export default function SaveTemplateDialog({ board, onClose }: { board: { id: string; title: string }; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState(board.title);
  const save = useMutation({
    mutationFn: () => saveAsTemplate(board.id, title.trim()),
    onSuccess: async (result) => {
      if (result.error !== null) {
        toast.error(result.error);
        return;
      }
      await queryClient.invalidateQueries({ queryKey: queryKeys.templates.all });
      const removed = result.data.images_removed;
      toast.success(
        `Saved "${result.data.title}" as a template`,
        removed
          ? { description: `${removed} ${removed === 1 ? "image" : "images"} couldn't be included (deleted, or from a board you can't open).` }
          : undefined,
      );
      onClose();
    },
  });
  const trimmed = title.trim();

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent onClick={(e) => e.stopPropagation()}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (trimmed) save.mutate();
          }}
        >
          <DialogHeader>
            <DialogTitle>Save as template</DialogTitle>
            <DialogDescription>Everyone in the workspace can start new boards from it, images included.</DialogDescription>
          </DialogHeader>
          <Input
            className="my-4"
            aria-label="Template name"
            value={title}
            maxLength={120}
            autoFocus
            disabled={save.isPending}
            onChange={(e) => setTitle(e.target.value)}
          />
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!trimmed || save.isPending}>
              {save.isPending ? "Saving..." : "Save template"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
