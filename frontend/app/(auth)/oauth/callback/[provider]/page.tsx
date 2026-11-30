import type { Metadata } from "next";
import { Suspense } from "react";
import OAuthCallback from "@/components/custom/auth/oauth-callback";

export const metadata: Metadata = { title: "Signing in" };

export default function Page() {
  return (
    <Suspense>
      <OAuthCallback />
    </Suspense>
  );
}
