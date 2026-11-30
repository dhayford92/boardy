"use client";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { MailWarningIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useProfile } from "@/hooks/use-workspaces";
import { resendVerificationAction } from "@/lib/actions/auth";

/** Nudges unverified users. Informational unless the instance requires verification. */
export default function VerifyEmailBanner() {
  const { data: me } = useProfile();
  const resend = useMutation({
    mutationFn: resendVerificationAction,
    onSuccess: (result) => {
      if (result.error !== null) toast.error(result.error);
      else toast.success("Verification email sent");
    },
  });

  if (!me || me.is_email_verified) return null;
  return (
    <div className="flex items-center justify-center gap-3 bg-amber-50 px-4 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">
      <MailWarningIcon className="size-4 shrink-0" />
      <span>Please verify your email address ({me.email}).</span>
      <Button size="xs" variant="outline" disabled={resend.isPending || resend.isSuccess} onClick={() => resend.mutate()}>
        {resend.isSuccess ? "Sent" : resend.isPending ? "Sending..." : "Resend email"}
      </Button>
    </div>
  );
}
