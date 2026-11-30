"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { useTheme } from "next-themes";
import { LogOutIcon, MoonIcon, SunIcon, UserIcon } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useProfile } from "@/hooks/use-workspaces";
import { logoutAction } from "@/lib/actions/auth";
import { initials } from "@/lib/utils";

export default function UserMenu() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data: me } = useProfile();
  const { resolvedTheme, setTheme } = useTheme();

  const signOut = async () => {
    await logoutAction();
    queryClient.clear(); // drop the previous user's cached data
    router.replace("/login");
    router.refresh();
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="rounded-full" aria-label="Account menu">
        <Avatar className="size-9">
          {me?.avatar_url && <AvatarImage src={me.avatar_url} alt="" />}
          <AvatarFallback>{me ? initials(me.full_name) : "…"}</AvatarFallback>
        </Avatar>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        {me && (
          <DropdownMenuLabel className="flex flex-col">
            <span className="truncate">{me.full_name}</span>
            <span className="text-muted-foreground truncate text-xs font-normal">{me.email}</span>
          </DropdownMenuLabel>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/settings/profile">
            <UserIcon /> Profile & security
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}>
          {resolvedTheme === "dark" ? <SunIcon /> : <MoonIcon />}
          {resolvedTheme === "dark" ? "Light mode" : "Dark mode"}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={signOut}>
          <LogOutIcon /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
