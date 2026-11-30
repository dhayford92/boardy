import type { Metadata } from "next";
import { Suspense } from "react";
import { LoadingState } from "@/components/ui/states";
import AcceptInvite from "./_components/accept-invite";

export const metadata: Metadata = { title: "Join workspace" };

export default function AcceptInvitePage() {
  return (
    <Suspense fallback={<LoadingState message="Loading invitation..." className="min-h-screen" />}>
      <AcceptInvite />
    </Suspense>
  );
}
