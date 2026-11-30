"use client";
import { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { PlusIcon, SearchIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import InviteDialog from "@/components/custom/workspaces/invite-dialog";
import UserMenu from "@/components/page/user-menu";
import VerifyEmailBanner from "@/components/page/verify-email-banner";
import { useDebounce } from "@/hooks/use-debounce";
import { hasRole, useCurrentWorkspace } from "@/hooks/use-workspaces";

export default function AppHeader() {
  const { workspace, slug } = useCurrentWorkspace();
  const [inviting, setInviting] = useState(false);
  const onBoardsPage = usePathname() === `/w/${slug}`;

  return (
    <header className="flex flex-col">
      <VerifyEmailBanner />
      <div className="flex items-center gap-4 p-5">
        <div className="flex-1">{onBoardsPage && <BoardSearch />}</div>
        {workspace && hasRole(workspace.role, "admin") && (
          <>
            <Button variant="outline" onClick={() => setInviting(true)}>
              <PlusIcon /> Invite members
            </Button>
            <InviteDialog workspace={workspace} open={inviting} onOpenChange={setInviting} />
          </>
        )}
        <UserMenu />
      </div>
    </header>
  );
}

/** Search lives in the URL (?search=) so results are shareable and survive refresh. */
function BoardSearch() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [value, setValue] = useState(params.get("search") ?? "");
  const debounced = useDebounce(value, 400);

  useEffect(() => {
    const next = new URLSearchParams(params.toString());
    if (debounced.trim()) next.set("search", debounced.trim());
    else next.delete("search");
    if (next.toString() !== params.toString()) router.replace(`${pathname}?${next.toString()}`.replace(/\?$/, ""));
  }, [debounced, params, pathname, router]);

  return (
    <div className="relative w-full max-w-[516px]">
      <SearchIcon className="text-muted-foreground absolute top-1/2 left-3 size-4 -translate-y-1/2" />
      <Input
        type="search"
        aria-label="Search boards"
        className="pl-9"
        placeholder="Search boards"
        value={value}
        onChange={(e) => setValue(e.target.value)}
      />
    </div>
  );
}
