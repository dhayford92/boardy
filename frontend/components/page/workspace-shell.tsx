"use client";
import { Suspense } from "react";
import { useRouter } from "next/navigation";
import { ErrorState, LoadingState, NotFoundState } from "@/components/ui/states";
import AppHeader from "@/components/page/app-header";
import WorkspaceRail from "@/components/page/workspace-rail";
import WorkspaceSidebar from "@/components/page/workspace-sidebar";
import { useCurrentWorkspace } from "@/hooks/use-workspaces";

/** Dashboard frame for /w/[slug]/*: rail | sidebar | header + content. */
export default function WorkspaceShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { workspace, isLoading, isError, error, refetch } = useCurrentWorkspace();

  let content: React.ReactNode = children;
  if (isLoading) content = <LoadingState variant="spinner" className="h-full" />;
  else if (isError) content = <ErrorState error={error} retry={{ onClick: () => void refetch() }} />;
  else if (!workspace) {
    content = (
      <NotFoundState
        title="Workspace not found"
        description="It doesn't exist, or you're not a member."
        action={{ label: "Go to my workspace", onClick: () => router.replace("/") }}
      />
    );
  }

  return (
    <main className="h-full min-h-screen">
      <WorkspaceRail />
      <div className="flex h-full min-h-screen gap-3 pl-[60px]">
        <Suspense>
          <WorkspaceSidebar />
        </Suspense>
        <div className="flex h-full min-w-0 flex-1 flex-col">
          <Suspense>
            <AppHeader />
          </Suspense>
          <div className="flex-1 px-6 pb-10">{content}</div>
        </div>
      </div>
    </main>
  );
}
