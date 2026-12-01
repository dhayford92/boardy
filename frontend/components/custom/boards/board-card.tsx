"use client";
import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { formatDistanceToNow } from "date-fns";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { LockIcon, MoreHorizontalIcon, StarIcon } from "lucide-react";
import BoardActions from "@/components/custom/boards/board-actions";
import { setFavorite } from "@/lib/actions/boards";
import { queryKeys } from "@/lib/constants/query-keys";
import type { Board } from "@/lib/models";
import { boardPlaceholder, cn } from "@/lib/utils";

interface BoardCardProps {
  board: Board;
  currentUserId: string | undefined;
  canManage: boolean;
  canDuplicate?: boolean;
  canRename?: boolean;
}

export default function BoardCard({ board, currentUserId, canManage, canDuplicate = true, canRename = true }: BoardCardProps) {
  const queryClient = useQueryClient();
  const favorite = useMutation({
    mutationFn: () => setFavorite(board.id, !board.is_favorite),
    onSuccess: async (result) => {
      if (result.error !== null) {
        toast.error(result.error);
        return;
      }
      await queryClient.invalidateQueries({ queryKey: queryKeys.boards.all }); // workspace + shared lists
    },
  });

  // An expired or missing preview falls back to the placeholder until the list hands out a new URL.
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const thumbnail = board.thumbnail_url && board.thumbnail_url !== failedUrl ? board.thumbnail_url : null;

  const author = board.author.id === currentUserId ? "You" : board.author.full_name;
  const created = formatDistanceToNow(new Date(board.created_at), { addSuffix: true });

  return (
    <Link href={`/board/${board.id}`} className="group focus-visible:ring-ring rounded-lg outline-none focus-visible:ring-2">
      <div className="flex aspect-[100/127] flex-col overflow-hidden rounded-lg border">
        <div className={cn("relative flex-1", thumbnail ? "bg-neutral-100" : "bg-amber-50")}>
          {thumbnail ? (
            // Presigned storage URL: unoptimized (no remotePatterns, and it changes on every fetch).
            <Image src={thumbnail} alt="" fill unoptimized className="object-contain" onError={() => setFailedUrl(thumbnail)} />
          ) : (
            <Image src={boardPlaceholder(board.id)} alt="" fill className="object-contain p-6" />
          )}
          <div className="absolute inset-0 bg-black opacity-0 transition-opacity group-hover:opacity-40" />
          <BoardActions board={board} canManage={canManage} canDuplicate={canDuplicate} canRename={canRename} side="right">
            <button
              type="button"
              aria-label={`Actions for ${board.title}`}
              onClick={(e) => e.preventDefault()}
              className="absolute top-1 right-1 px-3 py-2 text-white opacity-0 transition-opacity outline-none group-hover:opacity-100 focus-visible:opacity-100"
            >
              <MoreHorizontalIcon className="size-5" />
            </button>
          </BoardActions>
          {board.visibility === "private" && (
            <span className="bg-background/90 absolute top-2 left-2 flex items-center gap-1 rounded px-1.5 py-0.5 text-xs">
              <LockIcon className="size-3" /> Private
            </span>
          )}
        </div>
        <div className="bg-background relative p-3">
          <p className="max-w-[calc(100%-24px)] truncate text-[13px]">{board.title}</p>
          <p className="text-muted-foreground truncate text-xs opacity-0 transition-opacity group-hover:opacity-100">
            {author}, {created}
          </p>
          <button
            type="button"
            aria-label={board.is_favorite ? "Remove from favourites" : "Add to favourites"}
            aria-pressed={board.is_favorite}
            disabled={favorite.isPending}
            onClick={(e) => {
              e.preventDefault();
              favorite.mutate();
            }}
            className={cn(
              "absolute top-3 right-3 transition-opacity hover:text-blue-600 disabled:cursor-not-allowed",
              board.is_favorite ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100",
            )}
          >
            <StarIcon className={cn("size-4", board.is_favorite && "fill-blue-600 text-blue-600")} />
          </button>
        </div>
      </div>
    </Link>
  );
}

export function BoardCardSkeleton() {
  return <div className="bg-muted aspect-[100/127] animate-pulse rounded-lg border" />;
}
