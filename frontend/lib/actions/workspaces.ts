"use server";
import apiFetch from "@/hooks/apiFetch";
import { API_URLS } from "@/lib/constants/api-urls";
import type { Invite, InvitePreview, Workspace, WorkspaceMember, WorkspaceRole } from "@/lib/models";
import { splitEmails } from "@/lib/schemas/workspaces";
import { toPaginated, type Paginated } from "./pagination";
import { type ActionResult, run } from "./types";

// Workspaces/members per user are small; one page of 100 covers the M1 UI.
const ALL = { page: 1, limit: 100 };

export async function listWorkspaces() {
  return run(async () =>
    toPaginated<Workspace>(await apiFetch({ url: API_URLS.CORE.WORKSPACES.LIST, params: ALL, autoAuth: true })).data,
  );
}

export async function createWorkspace(input: { name: string }) {
  return run(() =>
    apiFetch<Workspace>({ method: "POST", url: API_URLS.CORE.WORKSPACES.LIST, data: input, autoAuth: true }),
  );
}

export async function updateWorkspace(id: string, input: { name: string }) {
  return run(() =>
    apiFetch<Workspace>({ method: "PATCH", url: API_URLS.CORE.WORKSPACES.DETAIL(id), data: input, autoAuth: true }),
  );
}

export async function deleteWorkspace(id: string) {
  return run(() =>
    apiFetch<{ message: string }>({ method: "DELETE", url: API_URLS.CORE.WORKSPACES.DETAIL(id), autoAuth: true }),
  );
}

export async function leaveWorkspace(id: string) {
  return run(() =>
    apiFetch<{ message: string }>({ method: "POST", url: API_URLS.CORE.WORKSPACES.LEAVE(id), autoAuth: true }),
  );
}

export async function listMembers(id: string): Promise<ActionResult<Paginated<WorkspaceMember>>> {
  return run(async () =>
    toPaginated<WorkspaceMember>(
      await apiFetch({ url: API_URLS.CORE.WORKSPACES.MEMBERS(id), params: ALL, autoAuth: true }),
    ),
  );
}

export async function updateMemberRole(id: string, userId: string, role: WorkspaceRole) {
  return run(() =>
    apiFetch<{ message: string }>({
      method: "PATCH",
      url: API_URLS.CORE.WORKSPACES.MEMBER(id, userId),
      data: { role },
      autoAuth: true,
    }),
  );
}

export async function removeMember(id: string, userId: string) {
  return run(() =>
    apiFetch<{ message: string }>({ method: "DELETE", url: API_URLS.CORE.WORKSPACES.MEMBER(id, userId), autoAuth: true }),
  );
}

export async function listInvites(id: string) {
  return run(async () =>
    toPaginated<Invite>(await apiFetch({ url: API_URLS.CORE.WORKSPACES.INVITES(id), params: ALL, autoAuth: true }))
      .data,
  );
}

export async function createInvites(id: string, input: { emails: string; role: "member" | "admin" }) {
  return run(() =>
    apiFetch<Invite[]>({
      method: "POST",
      url: API_URLS.CORE.WORKSPACES.INVITES(id),
      data: { emails: splitEmails(input.emails), role: input.role },
      autoAuth: true,
    }),
  );
}

export async function revokeInvite(id: string, inviteId: string) {
  return run(() =>
    apiFetch<{ message: string }>({ method: "DELETE", url: API_URLS.CORE.WORKSPACES.INVITE(id, inviteId), autoAuth: true }),
  );
}

export async function previewInvite(token: string) {
  return run(() => apiFetch<InvitePreview>({ url: API_URLS.CORE.INVITES.PREVIEW(token), autoAuth: true }));
}

export async function acceptInvite(token: string) {
  return run(() => apiFetch<Workspace>({ method: "POST", url: API_URLS.CORE.INVITES.ACCEPT(token), autoAuth: true }));
}
