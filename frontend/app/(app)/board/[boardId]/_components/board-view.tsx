"use client";
import { useParams, useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { NotFoundState } from "@/components/ui/states";
import { getBoard } from "@/lib/actions/boards";
import { unwrap } from "@/lib/actions/types";
import { queryKeys } from "@/lib/constants/query-keys";
import Canvas from "./canvas";
import CanvasLoading from "./loading";

export default function BoardView() {
  const { boardId } = useParams<{ boardId: string }>();
  const router = useRouter();
  const board = useQuery({ queryKey: queryKeys.boards.detail(boardId), queryFn: () => unwrap(getBoard(boardId)) });

  if (board.isLoading) return <CanvasLoading />;
  if (!board.data) {
    // 404 covers both "deleted" and "no access" (the API never reveals which).
    return (
      <div className="flex min-h-screen items-center justify-center">
        <NotFoundState
          title="Board not found"
          description="It may have been deleted, or you don't have access."
          action={{ label: "Back to my boards", onClick: () => router.replace("/") }}
        />
      </div>
    );
  }
  return <Canvas key={board.data.id} board={board.data} />; // one Yjs doc per board mount
}
