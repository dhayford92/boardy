"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { FieldGroup } from "@/components/ui/field";
import InputField from "@/components/custom/common/input-field";
import OAuthButtons from "@/components/custom/auth/oauth-buttons";
import { loginAction } from "@/lib/actions/auth";
import { loginSchema, type LoginInput } from "@/lib/schemas/auth";
import { safeNextPath } from "@/lib/utils";

export default function LoginForm() {
  const router = useRouter();
  const next = safeNextPath(useSearchParams().get("next"));
  const form = useForm<LoginInput>({ resolver: zodResolver(loginSchema), defaultValues: { email: "", password: "" } });

  const mutation = useMutation({
    mutationFn: loginAction,
    onSuccess: (result) => {
      if (result.error !== null) {
        toast.error(result.error);
        return;
      }
      form.reset(); // Next keeps visited routes mounted (hidden): don't leave the password in the DOM
      router.replace(next);
      router.refresh();
    },
  });

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1 text-center">
        <h1 className="text-2xl font-bold">Welcome back</h1>
        <p className="text-muted-foreground text-sm">Sign in to your boards</p>
      </div>
      <form onSubmit={form.handleSubmit((d) => mutation.mutate(d))}>
        <FieldGroup>
          <InputField control={form.control} name="email" label="Email" type="email" placeholder="you@example.com" disabled={mutation.isPending} />
          <InputField control={form.control} name="password" label="Password" type="password" disabled={mutation.isPending} />
          <div className="-mt-3 text-right">
            <Link href="/forgot-password" className="text-muted-foreground text-sm hover:underline">
              Forgot password?
            </Link>
          </div>
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending ? "Signing in..." : "Sign in"}
          </Button>
        </FieldGroup>
      </form>
      <OAuthButtons next={next} />
      <p className="text-muted-foreground text-center text-sm">
        New to Boardy?{" "}
        <Link href={next === "/" ? "/register" : `/register?next=${encodeURIComponent(next)}`} className="text-primary hover:underline">
          Create an account
        </Link>
      </p>
    </div>
  );
}
