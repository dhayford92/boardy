"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FieldGroup } from "@/components/ui/field";
import InputField from "@/components/custom/common/input-field";
import { hasRole } from "@/hooks/use-workspaces";
import { deleteWorkspace, leaveWorkspace, updateWorkspace } from "@/lib/actions/workspaces";
import { queryKeys } from "@/lib/constants/query-keys";
import type { Workspace } from "@/lib/models";
import { workspaceSchema, type WorkspaceInput } from "@/lib/schemas/workspaces";

export default function WorkspaceSettings({ workspace }: { workspace: Workspace }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [confirm, setConfirm] = useState<"leave" | "delete" | null>(null);
  const isAdmin = hasRole(workspace.role, "admin");
  const isOwner = workspace.role === "owner";

  const form = useForm<WorkspaceInput>({ resolver: zodResolver(workspaceSchema), values: { name: workspace.name } });
  const rename = useMutation({
    mutationFn: (d: WorkspaceInput) => updateWorkspace(workspace.id, d),
    onSuccess: async (result) => {
      if (result.error !== null) {
        toast.error(result.error);
        return;
      }
      await queryClient.invalidateQueries({ queryKey: queryKeys.workspaces.list() });
      toast.success("Workspace renamed");
    },
  });

  const exit = useMutation({
    mutationFn: (kind: "leave" | "delete") => (kind === "leave" ? leaveWorkspace(workspace.id) : deleteWorkspace(workspace.id)),
    onSuccess: async (result) => {
      if (result.error !== null) {
        toast.error(result.error);
        return;
      }
      setConfirm(null);
      toast.success(result.data.message);
      router.replace("/");
      await queryClient.invalidateQueries({ queryKey: queryKeys.workspaces.list() });
    },
  });

  return (
    <div className="flex max-w-xl flex-col gap-10">
      <section>
        <h2 className="text-2xl">Settings</h2>
        <form className="mt-6" onSubmit={form.handleSubmit((d) => rename.mutate(d))}>
          <FieldGroup>
            <InputField control={form.control} name="name" label="Workspace name" disabled={!isAdmin || rename.isPending} />
            {isAdmin && (
              <Button type="submit" className="self-start" disabled={rename.isPending || !form.formState.isDirty}>
                {rename.isPending ? "Saving..." : "Save"}
              </Button>
            )}
          </FieldGroup>
        </form>
      </section>

      <section className="border-destructive/40 rounded-lg border p-4">
        <h3 className="font-medium">Danger zone</h3>
        {isOwner ? (
          workspace.is_personal ? (
            <p className="text-muted-foreground mt-2 text-sm">Your personal workspace can&apos;t be deleted.</p>
          ) : (
            <>
              <p className="text-muted-foreground mt-2 text-sm">Deleting removes every board in this workspace for all members.</p>
              <Button variant="destructive" className="mt-4" onClick={() => setConfirm("delete")}>
                Delete workspace
              </Button>
            </>
          )
        ) : (
          <>
            <p className="text-muted-foreground mt-2 text-sm">You&apos;ll lose access to this workspace&apos;s boards.</p>
            <Button variant="destructive" className="mt-4" onClick={() => setConfirm("leave")}>
              Leave workspace
            </Button>
          </>
        )}
      </section>

      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={confirm === "delete" ? `Delete ${workspace.name}?` : `Leave ${workspace.name}?`}
        description={confirm === "delete" ? "This can't be undone from the app." : "You'll need a new invitation to rejoin."}
        confirmLabel={confirm === "delete" ? "Delete workspace" : "Leave workspace"}
        destructive
        pending={exit.isPending}
        onConfirm={() => confirm && exit.mutate(confirm)}
      />
    </div>
  );
}
