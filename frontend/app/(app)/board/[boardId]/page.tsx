import { Suspense } from "react";
import BoardView from "./_components/board-view";
import CanvasLoading from "./_components/loading";

/** Server wrapper: the client view reads URL params, so it streams in behind Suspense. */
export default function BoardPage() {
  return (
    <Suspense fallback={<CanvasLoading />}>
      <BoardView />
    </Suspense>
  );
}
