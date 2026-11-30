"use client";
import MembersPanel from "@/components/custom/workspaces/members-panel";
import { useCurrentWorkspace } from "@/hooks/use-workspaces";

export default function MembersPage() {
  const { workspace } = useCurrentWorkspace();
  return workspace ? <MembersPanel workspace={workspace} /> : null;
}
