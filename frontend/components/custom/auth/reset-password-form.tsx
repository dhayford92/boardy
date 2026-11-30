"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { FieldGroup } from "@/components/ui/field";
import { ErrorState } from "@/components/ui/states";
import InputField from "@/components/custom/common/input-field";
import { resetPasswordAction } from "@/lib/actions/auth";
import { resetPasswordFormSchema, type ResetPasswordFormInput } from "@/lib/schemas/auth";

export default function ResetPasswordForm() {
  const router = useRouter();
  const token = useSearchParams().get("token");
  const form = useForm<ResetPasswordFormInput>({
    resolver: zodResolver(resetPasswordFormSchema),
    defaultValues: { password: "", confirm_password: "" },
  });

  const mutation = useMutation({
    mutationFn: (data: ResetPasswordFormInput) => resetPasswordAction({ token: token ?? "", password: data.password }),
    onSuccess: (result) => {
      if (result.error !== null) {
        toast.error(result.error);
        return;
      }
      form.reset(); // don't leave the new password in the (hidden, still-mounted) route
      toast.success("Password updated. Sign in with your new password.");
      router.replace("/login");
    },
  });

  if (!token) {
    return (
      <ErrorState
        title="Invalid reset link"
        description="This link is missing its token. Request a new one."
        retry={{ label: "Request a new link", onClick: () => router.push("/forgot-password") }}
      />
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1 text-center">
        <h1 className="text-2xl font-bold">Choose a new password</h1>
        <p className="text-muted-foreground text-sm">You&apos;ll be signed out on all devices</p>
      </div>
      <form onSubmit={form.handleSubmit((d) => mutation.mutate(d))}>
        <FieldGroup>
          <InputField control={form.control} name="password" label="New password" type="password" disabled={mutation.isPending} />
          <InputField control={form.control} name="confirm_password" label="Confirm password" type="password" disabled={mutation.isPending} />
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending ? "Updating..." : "Update password"}
          </Button>
        </FieldGroup>
      </form>
      <Link href="/login" className="text-muted-foreground text-center text-sm hover:underline">
        Back to sign in
      </Link>
    </div>
  );
}
