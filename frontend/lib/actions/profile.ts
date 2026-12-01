"use server";
import apiFetch from "@/hooks/apiFetch";
import { API_URLS } from "@/lib/constants/api-urls";
import type { User } from "@/lib/models";
import type { ProfileInput } from "@/lib/schemas/auth";
import { clearTokenCookies } from "./auth";
import { run } from "./types";

export async function getProfile() {
  return run(() => apiFetch<User>({ url: API_URLS.PROFILE.ME, autoAuth: true }));
}

export async function updateProfile(input: ProfileInput) {
  return run(() => apiFetch<User>({ method: "PATCH", url: API_URLS.PROFILE.ME, data: input, autoAuth: true }));
}

export async function changePassword(input: { current_password?: string; new_password: string }) {
  return run(() =>
    apiFetch<{ message: string }>({ method: "PATCH", url: API_URLS.PROFILE.PASSWORD, data: input, autoAuth: true }),
  );
}

export async function deleteAccount() {
  const result = await run(() =>
    apiFetch<{ message: string }>({ method: "DELETE", url: API_URLS.PROFILE.ME, autoAuth: true }),
  );
  if (result.error === null) await clearTokenCookies();
  return result;
}

export interface AvatarUpload {
  avatar_id: string;
  upload_url: string; // presigned PUT straight to object storage, PNG only
  upload_headers: Record<string, string>;
  expires_in: number;
  max_bytes: number;
}

export async function createAvatarUpload() {
  return run(() => apiFetch<AvatarUpload>({ method: "POST", url: API_URLS.PROFILE.AVATAR, autoAuth: true }));
}

export async function completeAvatar(avatarId: string) {
  return run(() =>
    apiFetch<User>({ method: "POST", url: API_URLS.PROFILE.AVATAR_COMPLETE, data: { avatar_id: avatarId }, autoAuth: true }),
  );
}

export async function removeAvatar() {
  return run(() => apiFetch<User>({ method: "DELETE", url: API_URLS.PROFILE.AVATAR, autoAuth: true }));
}
