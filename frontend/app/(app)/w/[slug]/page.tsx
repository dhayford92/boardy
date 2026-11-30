"use client";
import { Suspense } from "react";
import BoardGrid from "@/components/custom/boards/board-grid";
import { useCurrentWorkspace } from "@/hooks/use-workspaces";

export default function WorkspaceBoardsPage() {
  const { workspace } = useCurrentWorkspace();
  if (!workspace) return null; // the shell renders loading / not-found
  return (
    <Suspense>
      <BoardGrid workspace={workspace} />
    </Suspense>
  );
}
