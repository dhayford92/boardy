import type { Metadata } from "next";
import { Suspense } from "react";
import ResetPasswordForm from "@/components/custom/auth/reset-password-form";

export const metadata: Metadata = { title: "Reset password" };

export default function Page() {
  return (
    <Suspense>
      <ResetPasswordForm />
    </Suspense>
  );
}
