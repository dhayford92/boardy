"use client";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MenuIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Hint } from "@/components/ui/hint";
import { Separator } from "@/components/ui/separator";
import BoardActions from "@/components/custom/boards/board-actions";
import { hasRole, useProfile, useWorkspaces } from "@/hooks/use-workspaces";
import type { BoardDetail } from "@/lib/models";
import { useRenameBoard } from "@/providers/rename-board-provider";

export default function Info({ board }: { board: BoardDetail }) {
  const router = useRouter();
  const openRename = useRenameBoard();
  const { data: me } = useProfile();
  const { data: workspaces } = useWorkspaces();
  const role = workspaces?.find((w) => w.id === board.workspace_id)?.role;
  const canManage = hasRole(role, "admin") || board.author.id === me?.id;

  return (
    <div className="bg-background absolute top-2 left-2 flex h-12 items-center rounded-md px-1.5 shadow-md">
      <Hint label="All boards" sideOffset={10}>
        <Button asChild variant="ghost" className="relative w-32 px-2">
          <Link href={`/w/${board.workspace_slug}`} aria-label={`Back to ${board.workspace_name}`}>
            <Image src="/logo.png" alt="" fill className="object-contain p-1" />
          </Link>
        </Button>
      </Hint>
      <Separator orientation="vertical" className="mx-1.5 my-2 !h-6" />
      <Hint label="Rename board" sideOffset={10}>
        <Button variant="ghost" className="px-2 text-base font-normal" onClick={() => openRename(board)}>
          {board.title}
        </Button>
      </Hint>
      <Separator orientation="vertical" className="mx-1.5 my-2 !h-6" />
      <BoardActions
        board={board}
        canManage={canManage}
        side="bottom"
        sideOffset={10}
        onDeleted={() => router.replace(`/w/${board.workspace_slug}`)}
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
