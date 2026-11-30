"use client";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { IconBrandGithub, IconBrandGoogle } from "@tabler/icons-react";
import { Button } from "@/components/ui/button";
import { FieldSeparator } from "@/components/ui/field";
import { getPublicConfigAction, oauthAuthorizeAction } from "@/lib/actions/auth";
import { unwrap } from "@/lib/actions/types";
import { queryKeys } from "@/lib/constants/query-keys";
import type { OAuthProvider } from "@/lib/models";

const LABELS: Record<OAuthProvider, { label: string; Icon: typeof IconBrandGithub }> = {
  github: { label: "GitHub", Icon: IconBrandGithub },
  google: { label: "Google", Icon: IconBrandGoogle },
};

export const OAUTH_NEXT_KEY = "boardy:oauth-next";

/** Renders only the providers this instance has configured (none → nothing). */
export default function OAuthButtons({ next }: { next?: string }) {
  const config = useQuery({
    queryKey: queryKeys.config.all,
    queryFn: () => unwrap(getPublicConfigAction()),
    staleTime: Infinity,
  });

  const start = useMutation({
    mutationFn: oauthAuthorizeAction,
    onSuccess: (result) => {
      if (result.error !== null) {
        toast.error(result.error);
        return;
      }
      if (next) sessionStorage.setItem(OAUTH_NEXT_KEY, next); // restored by the callback page
      window.location.assign(result.data.authorization_url);
    },
  });

  const providers = config.data?.oauth_providers ?? [];
  if (providers.length === 0) return null;

  return (
    <div className="flex flex-col gap-3">
      <FieldSeparator>or continue with</FieldSeparator>
      <div className="grid grid-cols-1 gap-2">
        {providers.map((provider) => {
          const { label, Icon } = LABELS[provider];
          return (
            <Button
              key={provider}
              type="button"
              variant="outline"
              disabled={start.isPending}
              onClick={() => start.mutate(provider)}
            >
              <Icon className="size-4" />
              {label}
            </Button>
          );
        })}
      </div>
    </div>
  );
}
