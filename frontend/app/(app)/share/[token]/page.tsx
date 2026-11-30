import type { Metadata } from "next";
import { Suspense } from "react";
import { LoadingState } from "@/components/ui/states";
import JoinBoard from "./_components/join-board";

export const metadata: Metadata = { title: "Shared board" };

export default function ShareLinkPage() {
  return (
    <Suspense fallback={<LoadingState message="Loading board..." className="min-h-screen" />}>
      <JoinBoard />
    </Suspense>
  );
}
