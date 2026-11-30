"use client";
import { useParams, useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { PresentationIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ErrorState, LoadingState } from "@/components/ui/states";
import { joinShareLink, previewShareLink } from "@/lib/actions/sharing";
import { unwrap } from "@/lib/actions/types";
import { queryKeys } from "@/lib/constants/query-keys";

const ROLE_TEXT = { viewer: "view", commenter: "view and comment on", editor: "edit" } as const;

/** Reached from a share link. The proxy sends signed-out visitors to /login?next=here. */
export default function JoinBoard() {
  const { token } = useParams<{ token: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const preview = useQuery({
    queryKey: queryKeys.boards.sharePreview(token),
    queryFn: () => unwrap(previewShareLink(token)),
    retry: false,
  });
  const join = useMutation({
    mutationFn: () => joinShareLink(token),
    onSuccess: async (result) => {
      if (result.error !== null) {
        toast.error(result.error);
        return;
      }
      await queryClient.invalidateQueries({ queryKey: queryKeys.boards.all });
      router.replace(`/board/${result.data.id}`);
    },
  });

  return (
    <main className="bg-muted/30 flex min-h-screen items-center justify-center p-6">
      <div className="bg-background w-full max-w-md rounded-xl border p-6 shadow-sm">
        {preview.isLoading && <LoadingState message="Loading board..." />}
        {preview.isError && (
          <ErrorState
            title="Link unavailable"
            error={preview.error}
            retry={{ label: "Go to my boards", onClick: () => router.replace("/") }}
          />
        )}
        {preview.data && (
          <div className="flex flex-col items-center gap-4 text-center">
            <div className="bg-muted flex size-14 items-center justify-center rounded-full">
              <PresentationIcon className="text-muted-foreground size-7" />
            </div>
            <h1 className="text-xl font-semibold">{preview.data.board_title}</h1>
            <p className="text-muted-foreground text-sm">
              {preview.data.created_by_name} shared this board from {preview.data.workspace_name}. You&apos;ll be able to{" "}
              {ROLE_TEXT[preview.data.role]} it.
            </p>
            <Button className="w-full" disabled={join.isPending} onClick={() => join.mutate()}>
              {join.isPending ? "Opening..." : "Open board"}
            </Button>
          </div>
        )}
      </div>
    </main>
  );
}
