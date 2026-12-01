"use client";
/** Side panel listing the board's comment threads (open / resolved). Clicking one focuses it. */
import { formatDistanceToNow } from "date-fns";
import { MessageSquareIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ErrorState, LoadingState } from "@/components/ui/states";
import { useThreads } from "@/hooks/use-comments";
import type { CommentThread } from "@/lib/models";
import { cn } from "@/lib/utils";

export type PanelTab = "open" | "resolved";

interface CommentsPanelProps {
  boardId: string;
  tab: PanelTab;
  onTab: (tab: PanelTab) => void;
  openThreads: CommentThread[];
  activeId: string | null;
  onFocus: (thread: CommentThread) => void;
  onClose: () => void;
}

export default function CommentsPanel({ boardId, tab, onTab, openThreads, activeId, onFocus, onClose }: CommentsPanelProps) {
  const resolved = useThreads(boardId, "resolved", tab === "resolved");
  const threads = tab === "open" ? openThreads : (resolved.data ?? []);

  return (
    <aside
      aria-label="Comments"
      onPointerDown={(e) => e.stopPropagation()}
      className="bg-background absolute top-16 right-2 bottom-2 flex w-80 flex-col rounded-md border shadow-md"
    >
      <div className="flex items-center gap-1 border-b p-2">
        <div role="tablist" className="bg-muted flex flex-1 gap-1 rounded-md p-0.5">
          {(["open", "resolved"] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              onClick={() => onTab(t)}
              className={cn("flex-1 rounded px-2 py-1 text-sm capitalize", tab === t ? "bg-background shadow-sm" : "text-muted-foreground")}
            >
              {t}
              {t === "open" && openThreads.length > 0 && ` (${openThreads.length})`}
            </button>
          ))}
        </div>
        <Button variant="ghost" size="icon" className="size-8" aria-label="Close comments" onClick={onClose}>
          <XIcon />
        </Button>
      </div>
      <div className="flex-1 overflow-y-auto">
        {tab === "resolved" && resolved.isLoading && <LoadingState />}
        {tab === "resolved" && resolved.isError && <ErrorState error={resolved.error} retry={{ onClick: () => void resolved.refetch() }} />}
        {threads.length === 0 && !(tab === "resolved" && (resolved.isLoading || resolved.isError)) && (
          <div className="text-muted-foreground flex flex-col items-center gap-2 p-8 text-center text-sm">
            <MessageSquareIcon className="size-6" />
            {tab === "open" ? "No open comments. Pick the comment tool and click anywhere on the board." : "No resolved comments yet."}
          </div>
        )}
        <ul>
          {threads.map((t) => {
            const first = t.comments[0];
            const replies = t.comments.length - 1;
            return (
              <li key={t.id}>
                <button
                  type="button"
                  onClick={() => onFocus(t)}
                  className={cn("hover:bg-muted w-full border-b px-3 py-2.5 text-left", t.id === activeId && "bg-muted")}
                >
                  <div className="flex items-baseline gap-1.5">
                    <span className="truncate text-sm font-medium">{first.author.full_name}</span>
                    <span className="text-muted-foreground shrink-0 text-xs">
                      {formatDistanceToNow(new Date(t.created_at), { addSuffix: true })}
                    </span>
                  </div>
                  <p className="line-clamp-2 text-sm break-words">{first.body}</p>
                  {replies > 0 && (
                    <p className="text-muted-foreground mt-0.5 text-xs">
                      {replies} {replies === 1 ? "reply" : "replies"}
                    </p>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </aside>
  );
}
