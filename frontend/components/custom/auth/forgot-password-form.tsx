"use client";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { MailCheckIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FieldGroup } from "@/components/ui/field";
import { EmptyState } from "@/components/ui/states";
import InputField from "@/components/custom/common/input-field";
import { forgotPasswordAction } from "@/lib/actions/auth";
import { forgotPasswordSchema, type ForgotPasswordInput } from "@/lib/schemas/auth";

export default function ForgotPasswordForm() {
  const form = useForm<ForgotPasswordInput>({ resolver: zodResolver(forgotPasswordSchema), defaultValues: { email: "" } });
  const mutation = useMutation({
    mutationFn: forgotPasswordAction,
    onSuccess: (result) => {
      if (result.error !== null) toast.error(result.error);
    },
  });

  if (mutation.data?.error === null) {
    return (
      <EmptyState
        icon={MailCheckIcon}
        title="Check your inbox"
        description="If an account exists for that email, we've sent a link to reset your password. It expires in 30 minutes."
      />
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1 text-center">
        <h1 className="text-2xl font-bold">Reset your password</h1>
        <p className="text-muted-foreground text-sm">We&apos;ll email you a reset link</p>
      </div>
      <form onSubmit={form.handleSubmit((d) => mutation.mutate(d))}>
        <FieldGroup>
          <InputField control={form.control} name="email" label="Email" type="email" disabled={mutation.isPending} />
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending ? "Sending..." : "Send reset link"}
          </Button>
        </FieldGroup>
      </form>
      <Link href="/login" className="text-muted-foreground text-center text-sm hover:underline">
        Back to sign in
      </Link>
    </div>
  );
}
