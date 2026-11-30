"use client";
import { useEffect, useRef } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useMutation } from "@tanstack/react-query";
import { MailCheckIcon } from "lucide-react";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { verifyEmailAction } from "@/lib/actions/auth";

/** Verifies the token from the emailed link once on mount. */
export default function VerifyEmailStatus() {
  const router = useRouter();
  const token = useSearchParams().get("token");
  const started = useRef(false);
  const mutation = useMutation({ mutationFn: verifyEmailAction });
  const { mutate } = mutation;

  useEffect(() => {
    if (token && !started.current) {
      started.current = true; // StrictMode double-invokes effects in dev
      mutate(token);
    }
  }, [token, mutate]);

  if (!token) return <ErrorState title="Invalid link" description="This verification link is missing its token." />;
  if (mutation.isPending || mutation.isIdle) return <LoadingState message="Verifying your email..." />;
  if (mutation.data?.error) {
    return <ErrorState title="Couldn't verify your email" description={mutation.data.error} />;
  }
  return (
    <EmptyState
      icon={MailCheckIcon}
      title="Email verified"
      description="Thanks! Your email address is confirmed."
      action={{ label: "Go to my boards", onClick: () => router.replace("/") }}
    />
  );
}
