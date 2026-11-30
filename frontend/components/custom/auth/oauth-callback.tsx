"use client";
import { useEffect, useRef } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useMutation } from "@tanstack/react-query";
import { ErrorState, LoadingState } from "@/components/ui/states";
import { oauthCallbackAction } from "@/lib/actions/auth";
import type { OAuthProvider } from "@/lib/models";
import { safeNextPath } from "@/lib/utils";
import { OAUTH_NEXT_KEY } from "./oauth-buttons";

const PROVIDERS: OAuthProvider[] = ["github", "google"];

/** Provider redirects here with ?code&state; the backend validates state and signs us in. */
export default function OAuthCallback() {
  const router = useRouter();
  const { provider } = useParams<{ provider: string }>();
  const params = useSearchParams();
  const code = params.get("code");
  const state = params.get("state");
  const providerError = params.get("error"); // e.g. the user clicked "Cancel"
  const started = useRef(false);

  const mutation = useMutation({
    mutationFn: (p: OAuthProvider) => oauthCallbackAction(p, { code: code ?? "", state: state ?? "" }),
    onSuccess: (result) => {
      if (result.error !== null) return;
      const next = safeNextPath(sessionStorage.getItem(OAUTH_NEXT_KEY));
      sessionStorage.removeItem(OAUTH_NEXT_KEY);
      router.replace(next);
      router.refresh();
    },
  });
  const { mutate } = mutation;
  const valid = PROVIDERS.includes(provider as OAuthProvider) && code && state && !providerError;

  useEffect(() => {
    if (valid && !started.current) {
      started.current = true;
      mutate(provider as OAuthProvider);
    }
  }, [valid, provider, mutate]);

  const failed = !valid || mutation.data?.error;
  if (failed) {
    return (
      <ErrorState
        title="Sign-in didn't complete"
        description={mutation.data?.error ?? "The provider didn't return a valid sign-in. Please try again."}
        retry={{ label: "Back to sign in", onClick: () => router.replace("/login") }}
      />
    );
  }
  return <LoadingState message="Signing you in..." />;
}
