"use client";
/** Keyboard shortcut reference (press ?, ADR-027). Keep in sync with canvas.tsx's key handler. */
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const GROUPS: { title: string; items: [string, string][] }[] = [
  {
    title: "Edit",
    items: [
      ["Undo / redo", "Ctrl Z · Ctrl Shift Z"],
      ["Copy / cut / paste", "Ctrl C · Ctrl X · Ctrl V"],
      ["Duplicate", "Ctrl D"],
      ["Select all", "Ctrl A"],
      ["Delete", "Del"],
      ["Nudge (10 px)", "Arrows (Shift)"],
      ["Edit text / label", "Double-click"],
      ["Finish editing, clear selection", "Esc"],
    ],
  },
  {
    title: "Arrange",
    items: [
      ["Group / ungroup", "Ctrl G · Ctrl Shift G"],
      ["Lock / unlock", "Ctrl Shift L"],
      ["Rotate in 15° steps", "Shift while rotating"],
      ["Skip snapping", "Hold Ctrl while dragging"],
    ],
  },
  {
    title: "View",
    items: [
      ["Pan", "Scroll"],
      ["Zoom at pointer", "Ctrl + scroll"],
      ["Zoom in / out", "Ctrl = · Ctrl −"],
      ["Zoom to 100%", "Ctrl 0"],
      ["Fit everything / selection", "Shift 1 · Shift 2"],
      ["Find on board", "Ctrl F"],
      ["Stop following", "Esc"],
      ["This sheet", "?"],
    ],
  },
];

export default function ShortcutSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription>On a Mac, use Cmd instead of Ctrl.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-6 sm:grid-cols-3">
          {GROUPS.map((g) => (
            <section key={g.title} aria-label={g.title}>
              <h3 className="text-muted-foreground mb-2 text-xs font-medium tracking-wide uppercase">{g.title}</h3>
              <dl className="space-y-1.5 text-sm">
                {g.items.map(([what, keys]) => (
                  <div key={what} className="flex flex-col">
                    <dt>{what}</dt>
                    <dd className="text-muted-foreground font-mono text-xs">{keys}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
