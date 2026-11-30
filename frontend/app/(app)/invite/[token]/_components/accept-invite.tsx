"use client";
import { useParams, useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { UsersIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ErrorState, LoadingState } from "@/components/ui/states";
import { useProfile } from "@/hooks/use-workspaces";
import { acceptInvite, previewInvite } from "@/lib/actions/workspaces";
import { unwrap } from "@/lib/actions/types";
import { queryKeys } from "@/lib/constants/query-keys";

/** Reached from the invite email. The proxy sends signed-out visitors to /login?next=here. */
export default function AcceptInvite() {
  const { token } = useParams<{ token: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data: me } = useProfile();
  const preview = useQuery({
    queryKey: queryKeys.invites.preview(token),
    queryFn: () => unwrap(previewInvite(token)),
    retry: false,
  });

  const accept = useMutation({
    mutationFn: () => acceptInvite(token),
    onSuccess: async (result) => {
      if (result.error !== null) {
        toast.error(result.error);
        return;
      }
      await queryClient.invalidateQueries({ queryKey: queryKeys.workspaces.list() });
      toast.success(`You joined ${result.data.name}`);
      router.replace(`/w/${result.data.slug}`);
    },
  });

  return (
    <main className="bg-muted/30 flex min-h-screen items-center justify-center p-6">
      <div className="bg-background w-full max-w-md rounded-xl border p-6 shadow-sm">
        {preview.isLoading && <LoadingState message="Loading invitation..." />}
        {preview.isError && (
          <ErrorState title="Invitation unavailable" error={preview.error} retry={{ label: "Go to my boards", onClick: () => router.replace("/") }} />
        )}
        {preview.data && (
          <div className="flex flex-col items-center gap-4 text-center">
            <div className="bg-muted flex size-14 items-center justify-center rounded-full">
              <UsersIcon className="text-muted-foreground size-7" />
            </div>
            <h1 className="text-xl font-semibold">Join {preview.data.workspace_name}</h1>
            <p className="text-muted-foreground text-sm">
              {preview.data.inviter_name} invited <strong>{preview.data.email}</strong> as {preview.data.role}.
            </p>
            {me && me.email !== preview.data.email ? (
              <p className="text-destructive text-sm">
                You&apos;re signed in as {me.email}. Sign in with the invited address to accept.
              </p>
            ) : (
              <Button className="w-full" disabled={accept.isPending} onClick={() => accept.mutate()}>
                {accept.isPending ? "Joining..." : "Accept invitation"}
              </Button>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
