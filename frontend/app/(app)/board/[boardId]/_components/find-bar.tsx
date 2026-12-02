"use client";
/** Find on board (Ctrl+F, ADR-027): type to search; Enter / Shift+Enter step through matches. */
import { useEffect, useRef } from "react";
import { ChevronDownIcon, ChevronUpIcon, SearchIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";

interface FindBarProps {
  query: string;
  onQuery: (query: string) => void;
  count: number;
  index: number; // current match, -1 when none
  onStep: (dir: 1 | -1) => void;
  onClose: () => void;
}

export default function FindBar({ query, onQuery, count, index, onStep, onClose }: FindBarProps) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  return (
    <div
      role="search"
      className="bg-background absolute top-2 left-1/2 flex h-12 -translate-x-1/2 items-center gap-1 rounded-md border px-2 shadow-md"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <SearchIcon className="text-muted-foreground size-4 shrink-0" />
      <input
        ref={ref}
        type="search"
        aria-label="Find on board"
        placeholder="Find on board"
        value={query}
        maxLength={200}
        onChange={(e) => onQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            onStep(e.shiftKey ? -1 : 1);
          } else if (e.key === "Escape") {
            e.preventDefault();
            onClose();
          } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
            e.preventDefault(); // already open: just keep focus here
            e.currentTarget.select();
          }
        }}
        className="w-48 bg-transparent text-sm outline-none [&::-webkit-search-cancel-button]:hidden"
      />
      <span className="text-muted-foreground w-14 text-right text-xs tabular-nums" aria-live="polite">
        {query.trim() ? (count ? `${index + 1} of ${count}` : "No results") : ""}
      </span>
      <Button variant="ghost" size="icon" className="size-8" aria-label="Previous match (Shift+Enter)" title="Previous (Shift+Enter)" disabled={!count} onClick={() => onStep(-1)}>
        <ChevronUpIcon />
      </Button>
      <Button variant="ghost" size="icon" className="size-8" aria-label="Next match (Enter)" title="Next (Enter)" disabled={!count} onClick={() => onStep(1)}>
        <ChevronDownIcon />
      </Button>
      <Button variant="ghost" size="icon" className="size-8" aria-label="Close find (Esc)" title="Close (Esc)" onClick={onClose}>
        <XIcon />
      </Button>
    </div>
  );
}
