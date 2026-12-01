"use client";
import Image from "next/image";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/states";
import BoardCard, { BoardCardSkeleton } from "@/components/custom/boards/board-card";
import NewBoardTile, { useCreateBoard } from "@/components/custom/boards/new-board-tile";
import TemplateStrip from "@/components/custom/templates/template-strip";
import { hasRole, useProfile } from "@/hooks/use-workspaces";
import { listBoards } from "@/lib/actions/boards";
import { unwrap } from "@/lib/actions/types";
import { queryKeys } from "@/lib/constants/query-keys";
import type { Workspace } from "@/lib/models";

const GRID = "mt-8 grid grid-cols-1 gap-5 pb-10 sm:grid-cols-2 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6";

export default function BoardGrid({ workspace }: { workspace: Workspace }) {
  const params = useSearchParams();
  const search = params.get("search") ?? "";
  const favorites = params.get("favorites") === "true";
  const { data: me } = useProfile();
  const create = useCreateBoard(workspace.id);

  const filters = { workspace_id: workspace.id, search, favorites };
  const boards = useQuery({
    queryKey: queryKeys.boards.list(filters),
    queryFn: () => unwrap(listBoards(filters)),
    placeholderData: (prev) => prev, // keep the grid while a new search loads
  });

  const heading = favorites ? "Favourite boards" : "Team boards";
  if (boards.isError) return <ErrorState error={boards.error} retry={{ onClick: () => void boards.refetch() }} />;

  if (boards.isLoading) {
    return (
      <section>
        <h2 className="text-2xl">{heading}</h2>
        <div className={GRID}>
          <NewBoardTile workspaceId={workspace.id} disabled />
          {Array.from({ length: 4 }).map((_, i) => (
            <BoardCardSkeleton key={i} />
          ))}
        </div>
      </section>
    );
  }

  const items = boards.data?.data ?? [];
  // Templates only on the plain "Team boards" view, not on search results or favourites.
  const strip = !search && !favorites ? <TemplateStrip workspaceId={workspace.id} /> : null;
  if (items.length === 0) {
    if (search) return <Empty image="/empty-search.svg" title="No results found" text="Try searching for something else." />;
    if (favorites) return <Empty image="/empty-fav.svg" title="No favourite boards" text="Star a board to find it here." />;
    return (
      <>
        {strip}
        <Empty image="/empty-note.svg" title="Create your first board" text={`Start a board for ${workspace.name}.`}>
          <Button size="lg" className="mt-6" disabled={create.isPending} onClick={() => create.mutate()}>
            {create.isPending ? "Creating..." : "Create board"}
          </Button>
        </Empty>
      </>
    );
  }

  const isAdmin = hasRole(workspace.role, "admin");
  return (
    <section>
      {strip}
      <h2 className="text-2xl">{heading}</h2>
      <div className={GRID}>
        <NewBoardTile workspaceId={workspace.id} />
        {items.map((board) => (
          <BoardCard key={board.id} board={board} currentUserId={me?.id} canManage={isAdmin || board.author.id === me?.id} />
        ))}
      </div>
    </section>
  );
}

function Empty({ image, title, text, children }: { image: string; title: string; text: string; children?: React.ReactNode }) {
  return (
    <div className="flex h-full min-h-[60vh] flex-col items-center justify-center text-center">
      <Image src={image} alt="" height={140} width={140} />
      <h2 className="mt-6 text-2xl font-semibold">{title}</h2>
      <p className="text-muted-foreground mt-2 text-sm">{text}</p>
      {children}
    </div>
  );
}
