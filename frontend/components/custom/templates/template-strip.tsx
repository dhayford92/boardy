"use client";
/** "Start from a template" row above the board grid (ADR-019): blank, built-in, workspace. */
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { LayoutTemplateIcon, PlusIcon, XIcon } from "lucide-react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import TemplatePreview from "@/components/custom/templates/template-preview";
import { createBoard } from "@/lib/actions/boards";
import { deleteTemplate, listTemplates } from "@/lib/actions/templates";
import { unwrap } from "@/lib/actions/types";
import { queryKeys } from "@/lib/constants/query-keys";
import type { WorkspaceTemplate } from "@/lib/models";
import { cn } from "@/lib/utils";

export default function TemplateStrip({ workspaceId }: { workspaceId: string }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState<WorkspaceTemplate | null>(null);
  const templates = useQuery({
    queryKey: queryKeys.templates.list(workspaceId),
    queryFn: () => unwrap(listTemplates(workspaceId)),
  });

  const create = useMutation({
    mutationFn: (t: { id?: string; title: string }) =>
      createBoard({ workspace_id: workspaceId, title: t.title, template_id: t.id }),
    onSuccess: async (result) => {
      if (result.error !== null) {
        toast.error(result.error);
        return;
      }
      await queryClient.invalidateQueries({ queryKey: queryKeys.boards.list() });
      router.push(`/board/${result.data.id}`);
    },
  });

  const remove = useMutation({
    mutationFn: (id: string) => deleteTemplate(id),
    onSuccess: async (result) => {
      if (result.error !== null) {
        toast.error(result.error);
        return;
      }
      setConfirming(null);
      await queryClient.invalidateQueries({ queryKey: queryKeys.templates.list(workspaceId) });
      toast.success("Template deleted");
    },
  });

  if (templates.isError) return null; // the board grid below still works; nothing to retry here
  const busyId = create.isPending ? (create.variables?.id ?? "blank") : null;

  return (
    <section className="mb-10">
      <h2 className="text-lg">Start from a template</h2>
      <div className="mt-3 flex gap-4 overflow-x-auto pb-2">
        <Tile title="Blank board" busy={busyId === "blank"} disabled={create.isPending} onClick={() => create.mutate({ title: "Untitled" })}>
          <div className="flex h-full items-center justify-center bg-neutral-100">
            <PlusIcon className="text-muted-foreground size-8 stroke-1" />
          </div>
        </Tile>
        {templates.isLoading &&
          Array.from({ length: 4 }).map((_, i) => <div key={i} className="bg-muted h-[148px] w-44 shrink-0 animate-pulse rounded-lg border" />)}
        {templates.data?.system.map((t) => (
          <Tile
            key={t.id}
            title={t.title}
            hint={t.description}
            busy={busyId === t.id}
            disabled={create.isPending}
            onClick={() => create.mutate({ id: t.id, title: t.title })}
          >
            <TemplatePreview layers={t.layers} />
          </Tile>
        ))}
        {templates.data?.workspace.map((t) => (
          <Tile
            key={t.id}
            title={t.title}
            hint={`Saved by ${t.created_by.full_name}`}
            busy={busyId === t.id}
            disabled={create.isPending}
            onClick={() => create.mutate({ id: t.id, title: t.title })}
            onDelete={t.can_delete ? () => setConfirming(t) : undefined}
          >
            {t.thumbnail_url ? (
              // eslint-disable-next-line @next/next/no-img-element -- presigned storage URL
              <img src={t.thumbnail_url} alt="" className="h-full w-full bg-neutral-100 object-contain" />
            ) : (
              <div className="flex h-full items-center justify-center bg-neutral-100">
                <LayoutTemplateIcon className="text-muted-foreground size-8 stroke-1" />
              </div>
            )}
          </Tile>
        ))}
      </div>
      <ConfirmDialog
        open={confirming !== null}
        onOpenChange={(open) => !open && setConfirming(null)}
        title={`Delete the "${confirming?.title}" template?`}
        description="Boards already made from it aren't affected."
        confirmLabel="Delete template"
        destructive
        pending={remove.isPending}
        onConfirm={() => confirming && remove.mutate(confirming.id)}
      />
    </section>
  );
}

function Tile({
  title,
  hint,
  busy,
  disabled,
  onClick,
  onDelete,
  children,
}: {
  title: string;
  hint?: string;
  busy: boolean;
  disabled: boolean;
  onClick: () => void;
  onDelete?: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="group relative w-44 shrink-0">
      <button
        type="button"
        title={hint}
        disabled={disabled}
        onClick={onClick}
        className={cn(
          "focus-visible:ring-ring w-full overflow-hidden rounded-lg border text-left transition outline-none hover:shadow-md focus-visible:ring-2",
          disabled && !busy && "opacity-60",
        )}
      >
        <div className="h-28">{children}</div>
        <p className="truncate px-3 py-2 text-[13px]">{busy ? "Creating..." : title}</p>
      </button>
      {onDelete && (
        <button
          type="button"
          aria-label={`Delete template ${title}`}
          onClick={onDelete}
          className="bg-background/90 absolute top-1.5 right-1.5 rounded p-1 opacity-0 shadow transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
        >
          <XIcon className="size-3.5" />
        </button>
      )}
    </div>
  );
}
