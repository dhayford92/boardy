"use client";
import { useState } from "react";
import Link from "next/link";
import { PlusIcon } from "lucide-react";
import { Hint } from "@/components/ui/hint";
import { Skeleton } from "@/components/ui/skeleton";
import CreateWorkspaceDialog from "@/components/custom/workspaces/create-workspace-dialog";
import { useCurrentWorkspace } from "@/hooks/use-workspaces";
import { cn, initials } from "@/lib/utils";

/** Narrow left rail: one tile per workspace + "create workspace". Replaces Clerk's org list. */
export default function WorkspaceRail() {
  const { data: workspaces, isLoading, slug } = useCurrentWorkspace();
  const [creating, setCreating] = useState(false);

  return (
    <aside className="fixed inset-y-0 left-0 z-10 flex w-[60px] flex-col gap-3 bg-blue-950 p-3 text-white">
      <nav aria-label="Workspaces" className="flex flex-col gap-3">
        {isLoading && Array.from({ length: 2 }).map((_, i) => <Skeleton key={i} className="aspect-square bg-white/20" />)}
        {workspaces?.map((ws) => (
          <Hint key={ws.id} label={ws.name} side="right" sideOffset={14}>
            <Link
              href={`/w/${ws.slug}`}
              aria-current={ws.slug === slug ? "page" : undefined}
              className={cn(
                "flex aspect-square items-center justify-center rounded-md bg-white/15 text-sm font-semibold opacity-60 transition hover:opacity-90",
                ws.slug === slug && "opacity-100 ring-2 ring-white/60",
              )}
            >
              {initials(ws.name)}
            </Link>
          </Hint>
        ))}
      </nav>
      <Hint label="Create workspace" side="right" sideOffset={14}>
        <button
          type="button"
          onClick={() => setCreating(true)}
          aria-label="Create workspace"
          className="flex aspect-square items-center justify-center rounded-md bg-white/25 transition hover:bg-white/35"
        >
          <PlusIcon className="size-5" />
        </button>
      </Hint>
      <CreateWorkspaceDialog open={creating} onOpenChange={setCreating} />
    </aside>
  );
}
