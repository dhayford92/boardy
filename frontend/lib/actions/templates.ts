"use server";
import apiFetch from "@/hooks/apiFetch";
import { buildUrl } from "@/lib/constants/api-urls";
import type { SavedTemplate, TemplateList } from "@/lib/models";
import { run } from "./types";

export async function listTemplates(workspaceId: string) {
  return run(() =>
    apiFetch<TemplateList>({ url: buildUrl("/client/templates", "core"), params: { workspace_id: workspaceId }, autoAuth: true }),
  );
}

export async function saveAsTemplate(boardId: string, title?: string) {
  return run(() =>
    apiFetch<SavedTemplate>({
      method: "POST",
      url: buildUrl(`/client/boards/${encodeURIComponent(boardId)}/save-as-template`, "core"),
      data: title ? { title } : {},
      autoAuth: true,
    }),
  );
}

export async function deleteTemplate(templateId: string) {
  return run(() =>
    apiFetch<{ message: string }>({
      method: "DELETE",
      url: buildUrl(`/client/templates/${encodeURIComponent(templateId)}`, "core"),
      autoAuth: true,
    }),
  );
}
