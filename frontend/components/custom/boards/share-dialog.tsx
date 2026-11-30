"use client";
import { useState } from "react";
import { formatDistanceToNow } from "date-fns";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CheckIcon, CopyIcon, Link2Icon, XIcon } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import {
  createShareLink,
  listBoardMembers,
  listShareLinks,
  removeBoardMember,
  revokeShareLink,
  updateBoardMember,
} from "@/lib/actions/sharing";
import { unwrap } from "@/lib/actions/types";
import { queryKeys } from "@/lib/constants/query-keys";
import type { BoardDetail, BoardRole } from "@/lib/models";
import { initials } from "@/lib/utils";

const ROLE_LABEL: Record<BoardRole, string> = {
  viewer: "Can view",
  commenter: "Can comment", // view-only until comments ship (M4)
  editor: "Can edit",
};
const EXPIRY = [
  { value: "never", label: "Never expires", days: null },
  { value: "7", label: "Expires in 7 days", days: 7 },
  { value: "30", label: "Expires in 30 days", days: 30 },
] as const;

export default function ShareDialog({ board, open, onOpenChange }: { board: BoardDetail; open: boolean; onOpenChange: (o: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Share “{board.title}”</DialogTitle>
          <DialogDescription>
            Workspace members already have access. Use a link to bring in people from outside.
          </DialogDescription>
        </DialogHeader>
        {open && (
          <div className="flex flex-col gap-5">
            <LinkSection boardId={board.id} />
            <Separator />
            <PeopleSection boardId={board.id} />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function LinkSection({ boardId }: { boardId: string }) {
  const queryClient = useQueryClient();
  const [role, setRole] = useState<BoardRole>("viewer");
  const [expiry, setExpiry] = useState<string>("never");
  const [created, setCreated] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const links = useQuery({ queryKey: queryKeys.boards.shareLinks(boardId), queryFn: () => unwrap(listShareLinks(boardId)) });

  const create = useMutation({
    mutationFn: () => createShareLink(boardId, { role, expires_in_days: EXPIRY.find((e) => e.value === expiry)?.days ?? null }),
    onSuccess: async (result) => {
      if (result.error !== null) {
        toast.error(result.error);
        return;
      }
      setCreated(result.data.url);
      await queryClient.invalidateQueries({ queryKey: queryKeys.boards.shareLinks(boardId) });
    },
  });
  const revoke = useMutation({
    mutationFn: (linkId: string) => revokeShareLink(boardId, linkId),
    onSuccess: async (result) => {
      if (result.error !== null) toast.error(result.error);
      else toast.success(result.data.message);
      await queryClient.invalidateQueries({ queryKey: queryKeys.boards.shareLinks(boardId) });
    },
  });

  const copy = async () => {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(created);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Couldn't copy the link");
    }
  };

  return (
    <section className="flex flex-col gap-3">
      <h3 className="text-sm font-medium">Share link</h3>
      <div className="flex gap-2">
        <Select value={role} onValueChange={(v) => setRole(v as BoardRole)}>
          <SelectTrigger className="w-36" aria-label="Link permission">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(Object.keys(ROLE_LABEL) as BoardRole[]).map((r) => (
              <SelectItem key={r} value={r}>
                {ROLE_LABEL[r]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={expiry} onValueChange={setExpiry}>
          <SelectTrigger className="flex-1" aria-label="Link expiry">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {EXPIRY.map((e) => (
              <SelectItem key={e.value} value={e.value}>
                {e.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button onClick={() => create.mutate()} disabled={create.isPending}>
          <Link2Icon /> {create.isPending ? "Creating..." : "Create"}
        </Button>
      </div>
      {created && (
        <div className="flex gap-2">
          <Input readOnly value={created} className="font-mono text-xs" onFocus={(e) => e.currentTarget.select()} aria-label="New share link" />
          <Button type="button" variant="outline" size="icon" onClick={copy} aria-label="Copy share link">
            {copied ? <CheckIcon /> : <CopyIcon />}
          </Button>
        </div>
      )}
      {created && <p className="text-muted-foreground -mt-1 text-xs">Copy it now: for security, the link is only shown once.</p>}
      {!!links.data?.length && (
        <ul className="divide-y rounded-md border text-sm">
          {links.data.map((link) => (
            <li key={link.id} className="flex items-center gap-2 px-3 py-2">
              <span className="flex-1">
                {ROLE_LABEL[link.role]} · by {link.created_by_name} ·{" "}
                {link.expires_at ? `expires ${formatDistanceToNow(new Date(link.expires_at), { addSuffix: true })}` : "no expiry"}
              </span>
              <Button variant="ghost" size="sm" disabled={revoke.isPending} onClick={() => revoke.mutate(link.id)}>
                Revoke
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function PeopleSection({ boardId }: { boardId: string }) {
  const queryClient = useQueryClient();
  const members = useQuery({ queryKey: queryKeys.boards.members(boardId), queryFn: () => unwrap(listBoardMembers(boardId)) });
  const invalidate = () => queryClient.invalidateQueries({ queryKey: queryKeys.boards.members(boardId) });

  const change = useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: BoardRole }) => updateBoardMember(boardId, userId, role),
    onSuccess: async (result) => {
      if (result.error !== null) toast.error(result.error);
      await invalidate();
    },
  });
  const remove = useMutation({
    mutationFn: (userId: string) => removeBoardMember(boardId, userId),
    onSuccess: async (result) => {
      if (result.error !== null) toast.error(result.error);
      else toast.success("Removed from board");
      await invalidate();
    },
  });

  return (
    <section className="flex flex-col gap-3">
      <h3 className="text-sm font-medium">People with link access</h3>
      {members.data?.length === 0 && <p className="text-muted-foreground text-sm">Nobody has joined through a link yet.</p>}
      <ul className="flex max-h-60 flex-col gap-2 overflow-y-auto">
        {members.data?.map((m) => (
          <li key={m.user_id} className="flex items-center gap-3">
            <Avatar className="size-8">
              {m.avatar_url && <AvatarImage src={m.avatar_url} alt="" />}
              <AvatarFallback className="text-xs">{initials(m.full_name)}</AvatarFallback>
            </Avatar>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{m.full_name}</p>
              <p className="text-muted-foreground truncate text-xs">{m.email}</p>
            </div>
            <Select value={m.role} onValueChange={(role) => change.mutate({ userId: m.user_id, role: role as BoardRole })}>
              <SelectTrigger size="sm" className="w-32" aria-label={`Permission for ${m.full_name}`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(ROLE_LABEL) as BoardRole[]).map((r) => (
                  <SelectItem key={r} value={r}>
                    {ROLE_LABEL[r]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button variant="ghost" size="icon-sm" aria-label={`Remove ${m.full_name}`} disabled={remove.isPending} onClick={() => remove.mutate(m.user_id)}>
              <XIcon />
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
