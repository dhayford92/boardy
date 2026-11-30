"use client";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { listWorkspaces } from "@/lib/actions/workspaces";
import { getProfile } from "@/lib/actions/profile";
import { unwrap } from "@/lib/actions/types";
import { queryKeys } from "@/lib/constants/query-keys";
import type { WorkspaceRole } from "@/lib/models";

export function useWorkspaces() {
  return useQuery({ queryKey: queryKeys.workspaces.list(), queryFn: () => unwrap(listWorkspaces()) });
}

/** The workspace named by the `/w/[slug]` URL, resolved from my workspace list. */
export function useCurrentWorkspace() {
  const { slug } = useParams<{ slug: string }>();
  const workspaces = useWorkspaces();
  const workspace = workspaces.data?.find((w) => w.slug === slug) ?? null;
  return { ...workspaces, workspace, slug };
}

export function useProfile() {
  return useQuery({ queryKey: queryKeys.profile.me(), queryFn: () => unwrap(getProfile()) });
}

const RANK: Record<WorkspaceRole, number> = { member: 1, admin: 2, owner: 3 };
export const hasRole = (role: WorkspaceRole | undefined, min: WorkspaceRole) => !!role && RANK[role] >= RANK[min];
