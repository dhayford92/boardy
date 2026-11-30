"use client";
import Image from "next/image";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeftIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/states";
import BoardCard, { BoardCardSkeleton } from "@/components/custom/boards/board-card";
import { useProfile } from "@/hooks/use-workspaces";
import { listSharedWithMe } from "@/lib/actions/sharing";
import { unwrap } from "@/lib/actions/types";
import { queryKeys } from "@/lib/constants/query-keys";

const GRID = "mt-8 grid grid-cols-1 gap-5 pb-10 sm:grid-cols-2 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6";

/** Boards opened through share links, outside my workspaces. */
export default function SharedWithMePage() {
  const { data: me } = useProfile();
  const boards = useQuery({ queryKey: queryKeys.boards.shared(), queryFn: () => unwrap(listSharedWithMe()) });

  return (
    <main className="mx-auto max-w-7xl p-6">
      <Button asChild variant="ghost" className="mb-4 -ml-3">
        <Link href="/">
          <ArrowLeftIcon /> My workspaces
        </Link>
      </Button>
      <h1 className="text-2xl">Shared with me</h1>
      <p className="text-muted-foreground mt-1 text-sm">Boards people outside your workspaces shared with you.</p>
      {boards.isError && <ErrorState error={boards.error} retry={{ onClick: () => void boards.refetch() }} />}
      {boards.isLoading && (
        <div className={GRID}>
          {Array.from({ length: 4 }).map((_, i) => (
            <BoardCardSkeleton key={i} />
          ))}
        </div>
      )}
      {boards.data?.length === 0 && (
        <div className="flex min-h-[50vh] flex-col items-center justify-center text-center">
          <Image src="/empty-search.svg" alt="" height={140} width={140} />
          <h2 className="mt-6 text-xl font-semibold">Nothing shared yet</h2>
          <p className="text-muted-foreground mt-2 text-sm">When someone sends you a board link, it shows up here.</p>
        </div>
      )}
      {!!boards.data?.length && (
        <div className={GRID}>
          {boards.data.map((board) => (
            <BoardCard
              key={board.id}
              board={board}
              currentUserId={me?.id}
              canManage={false}
              canDuplicate={false}
              canRename={board.role === "editor"}
            />
          ))}
        </div>
      )}
    </main>
  );
}
