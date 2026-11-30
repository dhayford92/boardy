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
