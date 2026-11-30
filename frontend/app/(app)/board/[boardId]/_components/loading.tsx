import { LoaderIcon } from "lucide-react";
import { InfoSkeleton } from "./info";
import { ParticipantsSkeleton } from "./presence";
import { ToolbarSkeleton } from "./toolbar";

export default function CanvasLoading() {
  return (
    <main className="relative flex h-screen w-full touch-none items-center justify-center bg-neutral-100 dark:bg-neutral-900">
      <LoaderIcon className="text-muted-foreground size-6 animate-spin" aria-label="Loading board" />
      <InfoSkeleton />
      <ParticipantsSkeleton />
      <ToolbarSkeleton />
    </main>
  );
}
