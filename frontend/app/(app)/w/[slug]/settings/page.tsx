"use client";
import WorkspaceSettings from "@/components/custom/workspaces/workspace-settings";
import { useCurrentWorkspace } from "@/hooks/use-workspaces";

export default function WorkspaceSettingsPage() {
  const { workspace } = useCurrentWorkspace();
  return workspace ? <WorkspaceSettings key={workspace.id} workspace={workspace} /> : null;
}
