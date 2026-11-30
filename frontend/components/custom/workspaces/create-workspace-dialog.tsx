"use client";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import InputField from "@/components/custom/common/input-field";
import { createWorkspace } from "@/lib/actions/workspaces";
import { queryKeys } from "@/lib/constants/query-keys";
import { workspaceSchema, type WorkspaceInput } from "@/lib/schemas/workspaces";

const FORM_ID = "create-workspace-form";

export default function CreateWorkspaceDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const form = useForm<WorkspaceInput>({ resolver: zodResolver(workspaceSchema), defaultValues: { name: "" } });
  const mutation = useMutation({
    mutationFn: createWorkspace,
    onSuccess: async (result) => {
      if (result.error !== null) {
        toast.error(result.error);
        return;
      }
      await queryClient.invalidateQueries({ queryKey: queryKeys.workspaces.list() });
      toast.success(`Created ${result.data.name}`);
      form.reset();
      onOpenChange(false);
      router.push(`/w/${result.data.slug}`);
    },
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !mutation.isPending && onOpenChange(o)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Create a workspace</DialogTitle>
          <DialogDescription>Workspaces hold your team&apos;s boards. You can invite people next.</DialogDescription>
        </DialogHeader>
        <form id={FORM_ID} onSubmit={form.handleSubmit((d) => mutation.mutate(d))}>
          <InputField control={form.control} name="name" label="Workspace name" placeholder="Design team" disabled={mutation.isPending} />
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={mutation.isPending}>
            Cancel
          </Button>
          <Button type="submit" form={FORM_ID} disabled={mutation.isPending}>
            {mutation.isPending ? "Creating..." : "Create workspace"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
