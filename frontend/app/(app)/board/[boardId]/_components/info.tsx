"use client";
import { useState, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MenuIcon, Share2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Hint } from "@/components/ui/hint";
import { Separator } from "@/components/ui/separator";
import BoardActions from "@/components/custom/boards/board-actions";
import ShareDialog from "@/components/custom/boards/share-dialog";
import { hasRole, useProfile, useWorkspaces } from "@/hooks/use-workspaces";
import type { BoardDetail } from "@/lib/models";
import { useRenameBoard } from "@/providers/rename-board-provider";

/** `actions`: extra buttons before the board menu (the canvas passes the export menu). */
export default function Info({ board, actions }: { board: BoardDetail; actions?: ReactNode }) {
  const router = useRouter();
  const openRename = useRenameBoard();
  const [sharing, setSharing] = useState(false);
  const { data: me } = useProfile();
  const { data: workspaces } = useWorkspaces();
  const workspaceRole = workspaces?.find((w) => w.id === board.workspace_id)?.role;
  const isMember = workspaceRole !== undefined; // guests reach boards through share links
  const isEditor = board.role === "editor";
  const canManage = isMember && (hasRole(workspaceRole, "admin") || board.author.id === me?.id);
  const home = isMember ? `/w/${board.workspace_slug}` : "/shared";

  return (
    <div className="bg-background absolute top-2 left-2 flex h-12 items-center rounded-md px-1.5 shadow-md">
      <Hint label={isMember ? "All boards" : "Shared with me"} sideOffset={10}>
        <Button asChild variant="ghost" className="relative w-32 px-2">
          <Link href={home} aria-label={isMember ? `Back to ${board.workspace_name}` : "Back to shared boards"}>
            <Image src="/logo.png" alt="" fill className="object-contain p-1" />
          </Link>
        </Button>
      </Hint>
      <Separator orientation="vertical" className="mx-1.5 my-2 !h-6" />
      {isEditor ? (
        <Hint label="Rename board" sideOffset={10}>
          <Button variant="ghost" className="px-2 text-base font-normal" onClick={() => openRename(board)}>
            {board.title}
          </Button>
        </Hint>
      ) : (
        <span className="px-2 text-base">{board.title}</span>
      )}
      <Separator orientation="vertical" className="mx-1.5 my-2 !h-6" />
      {isEditor && (
        <>
          <Hint label="Share" sideOffset={10}>
            <Button variant="ghost" size="icon" aria-label="Share board" onClick={() => setSharing(true)}>
              <Share2Icon />
            </Button>
          </Hint>
          <ShareDialog board={board} open={sharing} onOpenChange={setSharing} />
        </>
      )}
      {actions}
      <BoardActions
        board={board}
        canManage={canManage}
        canDuplicate={isMember}
        canRename={isEditor}
        side="bottom"
        sideOffset={10}
        onDeleted={() => router.replace(home)}
      >
        <Button variant="ghost" size="icon" aria-label="Board menu">
          <MenuIcon />
        </Button>
      </BoardActions>
    </div>
  );
}

export function InfoSkeleton() {
  return <div className="bg-background absolute top-2 left-2 flex h-12 w-[300px] items-center rounded-md shadow-md" />;
}
