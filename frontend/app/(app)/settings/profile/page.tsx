"use client";
import Link from "next/link";
import { ArrowLeftIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ErrorState, LoadingState } from "@/components/ui/states";
import ProfileSettings from "@/components/custom/profile/profile-settings";
import { useProfile } from "@/hooks/use-workspaces";

export default function ProfileSettingsPage() {
  const profile = useProfile();
  return (
    <main className="mx-auto max-w-3xl p-6">
      <Button asChild variant="ghost" className="mb-6 -ml-3">
        <Link href="/">
          <ArrowLeftIcon /> Back to boards
        </Link>
      </Button>
      <h1 className="mb-8 text-3xl font-semibold">Profile & security</h1>
      {profile.isLoading && <LoadingState />}
      {profile.isError && <ErrorState error={profile.error} retry={{ onClick: () => void profile.refetch() }} />}
      {profile.data && <ProfileSettings user={profile.data} />}
    </main>
  );
}
