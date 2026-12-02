"use client";
import { memo } from "react";
import { MousePointer2Icon } from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Hint } from "@/components/ui/hint";
import type { Peer } from "@/hooks/use-board-store";
import { initials } from "@/lib/utils";
import type { Camera } from "@/types/canvas";

/** Others' cursors, drawn in canvas space (inside the camera transform). */
export const CursorsPresence = memo(function CursorsPresence({ peers, camera }: { peers: Peer[]; camera: Camera }) {
  return (
    <>
      {peers.map((peer) =>
        peer.cursor ? (
          <foreignObject
            key={peer.clientId}
            className="pointer-events-none overflow-visible"
            style={{ transform: `translate(${peer.cursor.x}px, ${peer.cursor.y}px) scale(${1 / camera.zoom})`, transformOrigin: "0 0" }}
            height={50}
            width={(peer.user?.name?.length ?? 6) * 10 + 24}
          >
            <MousePointer2Icon className="size-5" style={{ fill: peer.user?.color, color: peer.user?.color }} />
            <div className="absolute left-5 rounded-md px-1.5 py-0.5 text-xs font-semibold text-white" style={{ backgroundColor: peer.user?.color }}>
              {peer.user?.name ?? "Teammate"}
            </div>
          </foreignObject>
        ) : null,
      )}
    </>
  );
});

const MAX_SHOWN = 3;

/** One avatar per person (a user may have several tabs open; my own other tabs are "me").
 * Clicking someone follows their view (ADR-027); clicking them again stops. */
export function Participants({
  peers,
  me,
  following,
  onFollow,
}: {
  peers: Peer[];
  me: { id: string; name: string; color: string } | null;
  following: string | null; // user id
  onFollow: (userId: string | null) => void;
}) {
  const people = new Map<string, { name: string; color?: string }>();
  for (const p of peers) {
    if (p.user?.id && p.user.id !== me?.id) people.set(p.user.id, { name: p.user.name ?? "Teammate", color: p.user.color });
  }
  // The person being followed always shows, even past the first three.
  if (following && people.has(following)) {
    const f = people.get(following)!;
    people.delete(following);
    const rest = [...people];
    people.clear();
    people.set(following, f);
    rest.forEach(([id, p]) => people.set(id, p));
  }
  const shown = [...people.entries()].slice(0, MAX_SHOWN);
  const more = people.size - shown.length;

  return (
    <div className="bg-background absolute top-2 right-2 flex h-12 items-center gap-1.5 rounded-md px-3 shadow-md" aria-label="People on this board">
      {shown.map(([id, p]) => (
        <PersonAvatar
          key={id}
          name={following === id ? `Stop following ${p.name}` : `Follow ${p.name}`}
          label={initials(p.name)}
          color={p.color}
          pressed={following === id}
          onClick={() => onFollow(following === id ? null : id)}
        />
      ))}
      {me && <PersonAvatar name={`${me.name} (you)`} label={initials(me.name)} color={me.color} />}
      {more > 0 && <PersonAvatar name={`${more} more`} label={`+${more}`} />}
    </div>
  );
}

function PersonAvatar({
  name,
  color,
  label,
  pressed,
  onClick,
}: {
  name: string;
  color?: string;
  label?: string;
  pressed?: boolean;
  onClick?: () => void;
}) {
  const avatar = (
    <Avatar className="size-8 border-2" style={{ borderColor: color }}>
      <AvatarFallback className="text-xs font-semibold">{label ?? initials(name)}</AvatarFallback>
    </Avatar>
  );
  return (
    <Hint label={name} sideOffset={10}>
      {onClick ? (
        <button
          type="button"
          aria-label={name}
          aria-pressed={pressed}
          onClick={onClick}
          className="rounded-full ring-offset-2 outline-none focus-visible:ring-2"
          style={pressed ? { boxShadow: `0 0 0 2px white, 0 0 0 4px ${color ?? "#2563eb"}` } : undefined}
        >
          {avatar}
        </button>
      ) : (
        avatar
      )}
    </Hint>
  );
}

export function ParticipantsSkeleton() {
  return <div className="bg-background absolute top-2 right-2 h-12 w-[100px] rounded-md shadow-md" />;
}
