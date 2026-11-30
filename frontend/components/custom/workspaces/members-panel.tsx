"use client";
import { useState } from "react";
import { formatDistanceToNow } from "date-fns";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { MoreHorizontalIcon } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ErrorState, ListSkeleton } from "@/components/ui/states";
import { hasRole, useProfile } from "@/hooks/use-workspaces";
import { listInvites, listMembers, removeMember, revokeInvite, updateMemberRole } from "@/lib/actions/workspaces";
import { unwrap } from "@/lib/actions/types";
import { queryKeys } from "@/lib/constants/query-keys";
import type { Workspace, WorkspaceMember, WorkspaceRole } from "@/lib/models";
import { initials } from "@/lib/utils";

type PendingAction =
  | { kind: "role"; member: WorkspaceMember; role: WorkspaceRole }
  | { kind: "remove"; member: WorkspaceMember };

export default function MembersPanel({ workspace }: { workspace: Workspace }) {
  const queryClient = useQueryClient();
  const { data: me } = useProfile();
  const isAdmin = hasRole(workspace.role, "admin");
  const isOwner = workspace.role === "owner";
  const [pending, setPending] = useState<PendingAction | null>(null);

  const members = useQuery({
    queryKey: queryKeys.workspaces.members(workspace.id),
    queryFn: () => unwrap(listMembers(workspace.id)),
  });

  const act = useMutation({
    mutationFn: async (action: PendingAction) =>
      action.kind === "role"
        ? updateMemberRole(workspace.id, action.member.user_id, action.role)
        : removeMember(workspace.id, action.member.user_id),
    onSuccess: async (result, action) => {
      if (result.error !== null) {
        toast.error(result.error);
        return;
      }
      await queryClient.invalidateQueries({ queryKey: queryKeys.workspaces.members(workspace.id) });
      if (action.kind === "role" && action.role === "owner") {
        await queryClient.invalidateQueries({ queryKey: queryKeys.workspaces.list() }); // my role changed
      }
      toast.success(result.data.message);
      setPending(null);
    },
  });

  // Mirrors the backend rules so we only offer actions that will succeed.
  const canEdit = (m: WorkspaceMember) =>
    isAdmin && m.user_id !== me?.id && m.role !== "owner" && (m.role !== "admin" || isOwner);

  return (
    <div className="flex max-w-3xl flex-col gap-10">
      <section>
        <h2 className="text-2xl">Members</h2>
        <p className="text-muted-foreground mt-1 text-sm">People who can see and edit {workspace.name}&apos;s boards.</p>
        <div className="mt-6">
          {members.isLoading && <ListSkeleton count={3} />}
          {members.isError && <ErrorState error={members.error} retry={{ onClick: () => void members.refetch() }} />}
          <ul className="divide-y rounded-lg border">
            {members.data?.data.map((m) => (
              <li key={m.user_id} className="flex items-center gap-3 p-3">
                <Avatar>
                  {m.avatar_url && <AvatarImage src={m.avatar_url} alt="" />}
                  <AvatarFallback>{initials(m.full_name)}</AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">
                    {m.full_name} {m.user_id === me?.id && <span className="text-muted-foreground">(you)</span>}
                  </p>
                  <p className="text-muted-foreground truncate text-xs">{m.email}</p>
                </div>
                <Badge variant={m.role === "member" ? "secondary" : "default"} className="capitalize">
                  {m.role}
                </Badge>
                {canEdit(m) ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon-sm" aria-label={`Manage ${m.full_name}`}>
                        <MoreHorizontalIcon />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {m.role === "member" ? (
                        <DropdownMenuItem onSelect={() => setPending({ kind: "role", member: m, role: "admin" })}>Make admin</DropdownMenuItem>
                      ) : (
                        <DropdownMenuItem onSelect={() => setPending({ kind: "role", member: m, role: "member" })}>Make member</DropdownMenuItem>
                      )}
                      {isOwner && (
                        <DropdownMenuItem onSelect={() => setPending({ kind: "role", member: m, role: "owner" })}>
                          Transfer ownership
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuSeparator />
                      <DropdownMenuItem variant="destructive" onSelect={() => setPending({ kind: "remove", member: m })}>
                        Remove from workspace
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : (
                  <span className="w-8" />
                )}
              </li>
            ))}
          </ul>
        </div>
      </section>

      {isAdmin && <PendingInvites workspace={workspace} />}

      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(o) => !o && setPending(null)}
        title={confirmTitle(pending, workspace.name)}
        description={
          pending?.kind === "role" && pending.role === "owner"
            ? "You'll become an admin. Only the new owner can undo this."
            : undefined
        }
        destructive={pending?.kind === "remove" || (pending?.kind === "role" && pending.role === "owner")}
        pending={act.isPending}
        onConfirm={() => pending && act.mutate(pending)}
      />
    </div>
  );
}

function confirmTitle(p: PendingAction | null, workspaceName: string): string {
  if (!p) return "";
  if (p.kind === "remove") return `Remove ${p.member.full_name} from ${workspaceName}?`;
  if (p.role === "owner") return `Transfer ownership to ${p.member.full_name}?`;
  return `Make ${p.member.full_name} ${p.role === "admin" ? "an admin" : "a member"}?`;
}

function PendingInvites({ workspace }: { workspace: Workspace }) {
  const queryClient = useQueryClient();
  const invites = useQuery({
    queryKey: queryKeys.workspaces.invites(workspace.id),
    queryFn: () => unwrap(listInvites(workspace.id)),
  });
  const revoke = useMutation({
    mutationFn: (inviteId: string) => revokeInvite(workspace.id, inviteId),
    onSuccess: async (result) => {
      if (result.error !== null) {
        toast.error(result.error);
        return;
      }
      await queryClient.invalidateQueries({ queryKey: queryKeys.workspaces.invites(workspace.id) });
      toast.success("Invitation revoked");
    },
  });

  if (!invites.data?.length) return null;
  return (
    <section>
      <h2 className="text-xl">Pending invitations</h2>
      <ul className="mt-4 divide-y rounded-lg border">
        {invites.data.map((invite) => (
          <li key={invite.id} className="flex items-center gap-3 p-3">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{invite.email}</p>
              <p className="text-muted-foreground text-xs">
                Invited by {invite.invited_by_name} · expires {formatDistanceToNow(new Date(invite.expires_at), { addSuffix: true })}
              </p>
            </div>
            <Badge variant="outline" className="capitalize">
              {invite.role}
            </Badge>
            <Button variant="ghost" size="sm" disabled={revoke.isPending} onClick={() => revoke.mutate(invite.id)}>
              Revoke
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
