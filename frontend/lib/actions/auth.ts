"use server";
/**
 * Auth server actions: httpOnly cookie storage + proactive token refresh.
 * Backend (see .claude/context/API.md): access JWT 60 min, refresh 30 d, stateless refresh that
 * returns only a new access token. Tokens never reach browser JS.
 */
import { cookies } from "next/headers";
import { jwtDecode } from "jwt-decode";
import apiFetch from "@/hooks/apiFetch";
import { API_URLS, ACCESS_TOKEN_COOKIE, REFRESH_TOKEN_COOKIE, SESSION_COOKIE } from "@/lib/constants/api-urls";
import type { AuthResponse, OAuthProvider, PublicConfig, TokenResponse } from "@/lib/models";
import type { ForgotPasswordInput, LoginInput, RegisterInput } from "@/lib/schemas/auth";
import { type ActionResult, run } from "./types";

const REFRESH_MAX_AGE = 30 * 24 * 60 * 60;
const COOKIE_OPTS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
};

async function setTokenCookies(t: TokenResponse): Promise<void> {
  const store = await cookies();
  try {
    store.set(ACCESS_TOKEN_COOKIE, t.access_token, { ...COOKIE_OPTS, maxAge: t.expires_in });
    // /auth/refresh returns no refresh token: keep the existing cookie in that case.
    if (t.refresh_token) {
      store.set(REFRESH_TOKEN_COOKIE, t.refresh_token, { ...COOKIE_OPTS, maxAge: REFRESH_MAX_AGE });
      store.set(SESSION_COOKIE, "active", { ...COOKIE_OPTS, httpOnly: false, maxAge: REFRESH_MAX_AGE });
    }
  } catch {
    // Server Components may not write cookies. The token is still returned to the caller for
    // this render, and the proxy persists refreshed tokens on the next navigation.
  }
}

export async function clearTokenCookies(): Promise<void> {
  const store = await cookies();
  try {
    store.delete(ACCESS_TOKEN_COOKIE);
    store.delete(REFRESH_TOKEN_COOKIE);
    store.delete(SESSION_COOKIE);
  } catch {
    /* read-only context (Server Component): nothing to clear from here */
  }
}

async function getRefreshToken(): Promise<string | null> {
  return (await cookies()).get(REFRESH_TOKEN_COOKIE)?.value ?? null;
}

/**
 * Return a valid access token, proactively refreshing an expired one when a refresh cookie
 * exists. apiFetch({ autoAuth: true }) calls this.
 */
export async function getAccessToken(): Promise<string | null> {
  const store = await cookies();
  const access = store.get(ACCESS_TOKEN_COOKIE)?.value;
  if (access) {
    try {
      const { exp } = jwtDecode<{ exp: number }>(access);
      if (exp > Math.floor(Date.now() / 1000) + 5) return access; // 5 s skew
    } catch {
      /* malformed: fall through to refresh */
    }
  }
  const refresh = store.get(REFRESH_TOKEN_COOKIE)?.value;
  if (!refresh) return null;
  const res = await refreshTokenAction(refresh);
  return res.error !== null ? null : res.data.access_token;
}

export async function refreshTokenAction(refreshToken?: string): Promise<ActionResult<TokenResponse>> {
  const token = refreshToken ?? (await getRefreshToken());
  const result = await run(async () => {
    if (!token) throw new Error("No refresh token");
    return apiFetch<TokenResponse>({ method: "POST", url: API_URLS.AUTH.REFRESH, data: { refresh_token: token } });
  });
  if (result.error === null) await setTokenCookies(result.data);
  else await clearTokenCookies();
  return result;
}

async function signIn(request: () => Promise<AuthResponse>): Promise<ActionResult<AuthResponse["user"]>> {
  const result = await run(request);
  if (result.error !== null) return result;
  await setTokenCookies(result.data);
  return { data: result.data.user, error: null };
}

export async function loginAction(input: LoginInput) {
  return signIn(() => apiFetch<AuthResponse>({ method: "POST", url: API_URLS.AUTH.LOGIN, data: input }));
}

export async function registerAction(input: RegisterInput) {
  return signIn(() => apiFetch<AuthResponse>({ method: "POST", url: API_URLS.AUTH.REGISTER, data: input }));
}

export async function oauthCallbackAction(provider: OAuthProvider, input: { code: string; state: string }) {
  return signIn(() =>
    apiFetch<AuthResponse>({ method: "POST", url: API_URLS.AUTH.OAUTH_CALLBACK(provider), data: input }),
  );
}

export async function oauthAuthorizeAction(provider: OAuthProvider) {
  return run(() =>
    apiFetch<{ authorization_url: string; state: string }>({ url: API_URLS.AUTH.OAUTH_AUTHORIZE(provider) }),
  );
}

export async function logoutAction(): Promise<void> {
  const refresh_token = await getRefreshToken();
  await run(() =>
    apiFetch({ method: "POST", url: API_URLS.AUTH.LOGOUT, data: { refresh_token }, autoAuth: true }),
  ); // log out locally regardless of the API result
  await clearTokenCookies();
}

export async function verifyEmailAction(token: string) {
  const result = await run(() =>
    apiFetch<{ message: string }>({ method: "POST", url: API_URLS.AUTH.VERIFY_EMAIL, data: { token } }),
  );
  // Refresh so the access token's email_verified claim is current (if signed in here).
  if (result.error === null && (await getRefreshToken())) await refreshTokenAction();
  return result;
}

export async function resendVerificationAction() {
  return run(() =>
    apiFetch<{ message: string }>({ method: "POST", url: API_URLS.AUTH.RESEND_VERIFICATION, autoAuth: true }),
  );
}

export async function forgotPasswordAction(input: ForgotPasswordInput) {
  return run(() =>
    apiFetch<{ message: string }>({ method: "POST", url: API_URLS.AUTH.FORGOT_PASSWORD, data: input }),
  );
}

export async function resetPasswordAction(input: { token: string; password: string }) {
  const result = await run(() =>
    apiFetch<{ message: string }>({ method: "POST", url: API_URLS.AUTH.RESET_PASSWORD, data: input }),
  );
  if (result.error === null) await clearTokenCookies(); // every session was revoked server-side
  return result;
}

export async function getPublicConfigAction(): Promise<ActionResult<PublicConfig>> {
  return run(() => apiFetch<PublicConfig>({ url: API_URLS.UTILS.CONFIG }));
}
