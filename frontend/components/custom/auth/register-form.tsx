"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm, type Path } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { FieldGroup } from "@/components/ui/field";
import InputField from "@/components/custom/common/input-field";
import OAuthButtons from "@/components/custom/auth/oauth-buttons";
import { registerAction } from "@/lib/actions/auth";
import { registerSchema, type RegisterInput } from "@/lib/schemas/auth";
import { safeNextPath } from "@/lib/utils";

export default function RegisterForm() {
  const router = useRouter();
  const next = safeNextPath(useSearchParams().get("next"));
  const form = useForm<RegisterInput>({
    resolver: zodResolver(registerSchema),
    defaultValues: { full_name: "", email: "", password: "" },
  });

  const mutation = useMutation({
    mutationFn: registerAction,
    onSuccess: (result) => {
      if (result.error === null) {
        form.reset(); // Next keeps visited routes mounted (hidden): don't leave the password in the DOM
        toast.success("Account created. Check your inbox to verify your email.");
        router.replace(next);
        router.refresh();
        return;
      }
      if (result.fieldErrors?.length) {
        result.fieldErrors.forEach(({ field, message }) => form.setError(field as Path<RegisterInput>, { message }));
      } else {
        toast.error(result.error);
      }
    },
  });

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1 text-center">
        <h1 className="text-2xl font-bold">Create your account</h1>
        <p className="text-muted-foreground text-sm">Start whiteboarding with your team</p>
      </div>
      <form onSubmit={form.handleSubmit((d) => mutation.mutate(d))}>
        <FieldGroup>
          <InputField control={form.control} name="full_name" label="Full name" placeholder="Ada Lovelace" disabled={mutation.isPending} />
          <InputField control={form.control} name="email" label="Email" type="email" placeholder="you@example.com" disabled={mutation.isPending} />
          <InputField control={form.control} name="password" label="Password" type="password" disabled={mutation.isPending} />
          <p className="text-muted-foreground -mt-3 text-xs">8+ characters with upper- and lowercase letters and a digit.</p>
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending ? "Creating account..." : "Create account"}
          </Button>
        </FieldGroup>
      </form>
      <OAuthButtons next={next} />
      <p className="text-muted-foreground text-center text-sm">
        Already have an account?{" "}
        <Link href={next === "/" ? "/login" : `/login?next=${encodeURIComponent(next)}`} className="text-primary hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}
