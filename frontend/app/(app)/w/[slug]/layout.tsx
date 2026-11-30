import { Suspense } from "react";
import { LoadingState } from "@/components/ui/states";
import WorkspaceShell from "@/components/page/workspace-shell";

/** The shell (and every page under it) reads the [slug] param, so it streams behind Suspense. */
export default function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<LoadingState variant="spinner" className="min-h-screen" />}>
      <WorkspaceShell>{children}</WorkspaceShell>
    </Suspense>
  );
}
