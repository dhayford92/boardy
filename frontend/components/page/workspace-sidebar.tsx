"use client";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { LayoutDashboardIcon, SettingsIcon, Share2Icon, StarIcon, UsersIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useCurrentWorkspace } from "@/hooks/use-workspaces";

export default function WorkspaceSidebar() {
  const { workspace, slug } = useCurrentWorkspace();
  const pathname = usePathname();
  const favorites = useSearchParams().get("favorites") === "true";
  const base = `/w/${slug}`;

  const links = [
    { href: base, label: "Team boards", Icon: LayoutDashboardIcon, active: pathname === base && !favorites },
    { href: `${base}?favorites=true`, label: "Favourite boards", Icon: StarIcon, active: pathname === base && favorites },
    { href: `${base}/members`, label: "Members", Icon: UsersIcon, active: pathname === `${base}/members` },
    { href: `${base}/settings`, label: "Settings", Icon: SettingsIcon, active: pathname === `${base}/settings` },
    { href: "/shared", label: "Shared with me", Icon: Share2Icon, active: pathname === "/shared" },
  ];

  return (
    <div className="hidden w-[206px] shrink-0 flex-col gap-6 pt-5 pl-5 lg:flex">
      <Link href="/" className="relative h-12 w-full">
        <Image src="/logo.png" alt="Boardy" fill className="object-contain object-left" />
      </Link>
      <div className="rounded-md border px-3 py-2">
        <p className="text-muted-foreground text-xs">Workspace</p>
        {workspace ? <p className="truncate font-medium">{workspace.name}</p> : <Skeleton className="mt-1 h-5 w-28" />}
      </div>
      <nav className="flex flex-col gap-1" aria-label="Workspace">
        {links.map(({ href, label, Icon, active }) => (
          <Button key={label} asChild variant={active ? "secondary" : "ghost"} size="lg" className="justify-start px-2 font-normal">
            <Link href={href} aria-current={active ? "page" : undefined}>
              <Icon className="size-4" />
              {label}
            </Link>
          </Button>
        ))}
      </nav>
    </div>
  );
}
