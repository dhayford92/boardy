"use client";
import { useState } from "react";
import { DownloadIcon, LoaderIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Hint } from "@/components/ui/hint";
import type { BoardStore } from "@/lib/board/store";
import { exportBoard, type ExportFormat } from "@/lib/board/export";

const FORMATS: { format: ExportFormat; label: string; hint: string }[] = [
  { format: "png", label: "PNG image", hint: "2×, white background" },
  { format: "svg", label: "SVG", hint: "scalable, for editing" },
  { format: "pdf", label: "PDF", hint: "one page" },
];

/** Download the board (or the current selection) as PNG, SVG or PDF. Available to every role. */
export default function ExportMenu({ title, store, selection }: { title: string; store: BoardStore; selection: string[] }) {
  const [busy, setBusy] = useState<ExportFormat | null>(null);
  const [selectionOnly, setSelectionOnly] = useState(true);
  const useSelection = selectionOnly && selection.length > 0;

  const run = async (format: ExportFormat) => {
    setBusy(format);
    try {
      // Read the store at click time: the menu doesn't re-render on every board change.
      const done = await exportBoard(format, {
        title,
        order: store.order,
        layers: store.layers,
        selection: useSelection ? selection : undefined,
      });
      if (!done) toast.info("There's nothing on the board to export yet.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Export failed");
    } finally {
      setBusy(null);
    }
  };

  return (
    <DropdownMenu>
      <Hint label="Export" sideOffset={10}>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label="Export board" disabled={busy !== null}>
            {busy ? <LoaderIcon className="animate-spin" /> : <DownloadIcon />}
          </Button>
        </DropdownMenuTrigger>
      </Hint>
      <DropdownMenuContent side="bottom" sideOffset={10} align="start" className="w-56">
        <DropdownMenuLabel>Export {useSelection ? "selection" : "board"}</DropdownMenuLabel>
        {FORMATS.map(({ format, label, hint }) => (
          <DropdownMenuItem key={format} onSelect={() => void run(format)}>
            <span>{label}</span>
            <span className="text-muted-foreground ml-auto text-xs">{hint}</span>
          </DropdownMenuItem>
        ))}
        {selection.length > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuCheckboxItem
              checked={selectionOnly}
              onCheckedChange={setSelectionOnly}
              onSelect={(e) => e.preventDefault()} // keep the menu open while toggling
            >
              Selection only ({selection.length})
            </DropdownMenuCheckboxItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
