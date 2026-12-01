"use client";
/**
 * Comment pins, the thread popover and the new-comment composer (ADR-018). Plain HTML over the
 * SVG canvas, positioned from canvas coordinates through the camera, so text inputs, focus and
 * scrolling behave normally. Pins pinned to a shape follow it.
 */
import { useEffect, useRef, useState } from "react";
import { formatDistanceToNow } from "date-fns";
import { CheckIcon, PencilIcon, RotateCcwIcon, Trash2Icon, XIcon } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Textarea } from "@/components/ui/textarea";
import { useCommentActions } from "@/hooks/use-comments";
import type { BoardComment, CommentAnchor, CommentThread, CommentUser } from "@/lib/models";
import { cn, initials } from "@/lib/utils";
import { isBox, type Camera, type Layer, type Point } from "@/types/canvas";

const CARD_WIDTH = 320;
const MAX_BODY = 5000;

/** Where a pin points, in canvas coordinates: on its layer if that still exists. */
export function anchorPoint(anchor: CommentAnchor, layers: Map<string, Layer>): Point {
  const layer = anchor.layer_id ? layers.get(anchor.layer_id) : undefined;
  if (isBox(layer) && anchor.dx != null && anchor.dy != null) return { x: layer.x + anchor.dx, y: layer.y + anchor.dy };
  return { x: anchor.x, y: anchor.y };
}

const toScreen = (p: Point, camera: Camera): Point => ({ x: p.x * camera.zoom + camera.x, y: p.y * camera.zoom + camera.y });

interface CommentsLayerProps {
  boardId: string;
  threads: CommentThread[];
  layers: Map<string, Layer>;
  camera: Camera;
  activeId: string | null;
  onActivate: (id: string | null) => void;
  draft: CommentAnchor | null;
  onDraftDone: () => void;
  canComment: boolean;
}

export default function CommentsLayer({ boardId, threads, layers, camera, activeId, onActivate, draft, onDraftDone, canComment }: CommentsLayerProps) {
  const actions = useCommentActions(boardId);
  const active = threads.find((t) => t.id === activeId) ?? null;

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      {threads.map((t) => {
        // Resolved threads only show their pin while open from the panel.
        if (t.resolved_at && t.id !== activeId) return null;
        const p = toScreen(anchorPoint(t.anchor, layers), camera);
        return <Pin key={t.id} at={p} user={t.created_by} count={t.comments.length} active={t.id === activeId} resolved={!!t.resolved_at} onClick={() => onActivate(t.id === activeId ? null : t.id)} />;
      })}
      {draft && (
        <>
          <Pin at={toScreen(anchorPoint(draft, layers), camera)} active />
          <Card at={toScreen(anchorPoint(draft, layers), camera)}>
            <Composer
              autoFocus
              placeholder="Add a comment"
              submitLabel="Comment"
              pending={actions.pending}
              onCancel={onDraftDone}
              onSubmit={async (body) => {
                if (await actions.create(draft, body)) onDraftDone();
              }}
            />
          </Card>
        </>
      )}
      {active && !draft && (
        <Card at={toScreen(anchorPoint(active.anchor, layers), camera)}>
          <ThreadView thread={active} canComment={canComment} actions={actions} onClose={() => onActivate(null)} />
        </Card>
      )}
    </div>
  );
}

function Pin({ at, user, count, active, resolved, onClick }: { at: Point; user?: CommentUser; count?: number; active?: boolean; resolved?: boolean; onClick?: () => void }) {
  return (
    <button
      type="button"
      aria-label={user ? `Comment thread by ${user.full_name}${count && count > 1 ? `, ${count} comments` : ""}` : "New comment"}
      onClick={onClick}
      onPointerDown={(e) => e.stopPropagation()}
      style={{ left: at.x, top: at.y }}
      className={cn(
        "bg-background pointer-events-auto absolute flex size-8 -translate-y-full items-center justify-center rounded-full rounded-bl-none border-2 text-[11px] font-semibold shadow-md transition-transform hover:scale-110",
        active ? "border-blue-600" : "border-white",
        resolved && "opacity-70",
      )}
    >
      {user ? (
        <Avatar className="size-6">
          {user.avatar_url && <AvatarImage src={user.avatar_url} alt="" />}
          <AvatarFallback className="bg-amber-200 text-[10px]">{initials(user.full_name)}</AvatarFallback>
        </Avatar>
      ) : (
        <span className="size-2 rounded-full bg-blue-600" />
      )}
      {count && count > 1 ? (
        <span className="absolute -top-1.5 -right-1.5 rounded-full bg-blue-600 px-1 text-[10px] leading-4 text-white">{count}</span>
      ) : null}
    </button>
  );
}

/** Popover card next to a pin, flipped/clamped to stay on screen. */
function Card({ at, children }: { at: Point; children: React.ReactNode }) {
  const vw = typeof window === "undefined" ? 1200 : window.innerWidth;
  const vh = typeof window === "undefined" ? 800 : window.innerHeight;
  const left = at.x + 24 + CARD_WIDTH > vw - 8 ? Math.max(8, at.x - 24 - CARD_WIDTH) : at.x + 24;
  const top = Math.min(Math.max(8, at.y - 32), vh * 0.4 - 8);
  return (
    <div
      role="dialog"
      aria-label="Comment thread"
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      style={{ left, top, width: CARD_WIDTH }}
      className="bg-background pointer-events-auto absolute flex max-h-[60vh] flex-col rounded-lg border shadow-xl"
    >
      {children}
    </div>
  );
}

type Actions = ReturnType<typeof useCommentActions>;

function ThreadView({ thread, canComment, actions, onClose }: { thread: CommentThread; canComment: boolean; actions: Actions; onClose: () => void }) {
  const resolved = !!thread.resolved_at;
  return (
    <>
      <div className="flex items-center gap-1 border-b px-3 py-2">
        <p className="flex-1 truncate text-sm font-medium">
          {resolved ? `Resolved by ${thread.resolved_by?.full_name ?? "someone"}` : "Comments"}
        </p>
        {canComment && (
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            aria-label={resolved ? "Reopen thread" : "Resolve thread"}
            title={resolved ? "Reopen" : "Resolve"}
            disabled={actions.pending}
            onClick={async () => {
              if ((await actions.setResolved(thread.id, !resolved)) && !resolved) onClose();
            }}
          >
            {resolved ? <RotateCcwIcon /> : <CheckIcon />}
          </Button>
        )}
        <Button variant="ghost" size="icon" className="size-7" aria-label="Close thread" onClick={onClose}>
          <XIcon />
        </Button>
      </div>
      <ol className="flex-1 space-y-3 overflow-y-auto px-3 py-3">
        {thread.comments.map((c) => (
          <CommentItem key={c.id} comment={c} actions={actions} isOnly={thread.comments.length === 1} onThreadGone={onClose} />
        ))}
      </ol>
      {canComment && (
        <div className="border-t p-2">
          <Composer key={thread.id} placeholder="Reply" submitLabel="Reply" pending={actions.pending} onCancel={onClose} onSubmit={(body) => actions.reply(thread.id, body)} />
        </div>
      )}
    </>
  );
}

function CommentItem({ comment, actions, isOnly, onThreadGone }: { comment: BoardComment; actions: Actions; isOnly: boolean; onThreadGone: () => void }) {
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  return (
    <li className="group flex gap-2">
      <Avatar className="mt-0.5 size-7">
        {comment.author.avatar_url && <AvatarImage src={comment.author.avatar_url} alt="" />}
        <AvatarFallback className="text-[10px]">{initials(comment.author.full_name)}</AvatarFallback>
      </Avatar>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-1.5">
          <span className="truncate text-sm font-medium">{comment.author.full_name}</span>
          <span className="text-muted-foreground shrink-0 text-xs">
            {formatDistanceToNow(new Date(comment.created_at), { addSuffix: true })}
            {comment.edited_at && " (edited)"}
          </span>
          {!editing && (comment.can_edit || comment.can_delete) && (
            <span className="ml-auto flex shrink-0 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
              {comment.can_edit && (
                <Button variant="ghost" size="icon" className="size-6" aria-label="Edit comment" onClick={() => setEditing(true)}>
                  <PencilIcon className="size-3.5" />
                </Button>
              )}
              {comment.can_delete && (
                <Button variant="ghost" size="icon" className="size-6" aria-label="Delete comment" onClick={() => setConfirming(true)}>
                  <Trash2Icon className="size-3.5" />
                </Button>
              )}
            </span>
          )}
        </div>
        {editing ? (
          <Composer
            autoFocus
            initial={comment.body}
            submitLabel="Save"
            pending={actions.pending}
            onCancel={() => setEditing(false)}
            onSubmit={async (body) => {
              if (await actions.edit(comment.id, body)) setEditing(false);
            }}
          />
        ) : (
          // Text node, never HTML (XSS): pre-wrap keeps the author's line breaks.
          <p className="text-sm break-words whitespace-pre-wrap">{comment.body}</p>
        )}
      </div>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={isOnly ? "Delete this thread?" : "Delete this comment?"}
        description={isOnly ? "It's the only comment, so the whole thread goes with it." : "This can't be undone."}
        confirmLabel="Delete"
        destructive
        pending={actions.pending}
        onConfirm={async () => {
          if (await actions.remove(comment.id)) {
            setConfirming(false);
            if (isOnly) onThreadGone();
          }
        }}
      />
    </li>
  );
}

/** Textarea + submit. Ctrl/Cmd+Enter submits, Escape cancels. Clears itself after a reply. */
function Composer({
  initial = "",
  placeholder,
  submitLabel,
  pending,
  autoFocus,
  onSubmit,
  onCancel,
}: {
  initial?: string;
  placeholder?: string;
  submitLabel: string;
  pending: boolean;
  autoFocus?: boolean;
  onSubmit: (body: string) => Promise<boolean | void>;
  onCancel: () => void;
}) {
  const [body, setBody] = useState(initial);
  const trimmed = body.trim();
  const ref = useRef<HTMLTextAreaElement>(null);
  // Not the autoFocus attribute: the composer mounts during the canvas' pointerdown, and the
  // browser's mousedown default then moves focus back to the page. Focus on the next frame.
  useEffect(() => {
    if (!autoFocus) return;
    const frame = requestAnimationFrame(() => {
      const el = ref.current;
      el?.focus();
      el?.setSelectionRange(el.value.length, el.value.length);
    });
    return () => cancelAnimationFrame(frame);
  }, [autoFocus]);
  const submit = async () => {
    if (!trimmed || pending) return;
    const ok = await onSubmit(trimmed);
    if (ok !== false) setBody("");
  };
  return (
    <form
      className="flex flex-col gap-2 p-1"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <Textarea
        ref={ref}
        value={body}
        maxLength={MAX_BODY}
        placeholder={placeholder}
        aria-label={placeholder ?? submitLabel}
        rows={2}
        className="max-h-40 min-h-16 resize-none text-sm"
        onChange={(e) => setBody(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation(); // keep canvas shortcuts (Delete, Ctrl+Z) out of the textarea
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            void submit();
          } else if (e.key === "Escape") {
            e.preventDefault();
            onCancel();
          }
        }}
      />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={!trimmed || pending}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
