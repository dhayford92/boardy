"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { listWorkspaces } from "@/lib/actions/workspaces";
import { unwrap } from "@/lib/actions/types";
import { queryKeys } from "@/lib/constants/query-keys";
import { ErrorState, LoadingState } from "@/components/ui/states";

/** `/` → the user's first workspace (their personal one is oldest). The proxy guarantees a session. */
export default function HomeRedirect() {
  const router = useRouter();
  const workspaces = useQuery({ queryKey: queryKeys.workspaces.list(), queryFn: () => unwrap(listWorkspaces()) });

  useEffect(() => {
    const first = workspaces.data?.[0];
    if (first) router.replace(`/w/${first.slug}`);
  }, [workspaces.data, router]);

  if (workspaces.isError) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <ErrorState error={workspaces.error} retry={{ onClick: () => void workspaces.refetch() }} />
      </div>
    );
  }
  return <LoadingState variant="spinner" message="Opening your workspace..." className="min-h-screen" />;
}
