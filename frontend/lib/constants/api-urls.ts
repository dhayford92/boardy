/**
 * Centralized API endpoints, mirroring the backend mount split (/users, /core, /utils) + /api/v1.
 *
 * Deviation (ADR-012): the base URL is the server-only runtime `API_URL`. Every API call goes
 * through server actions in M1, so the browser never needs it and one Docker image can point at
 * any backend (e.g. http://backend:8000 inside compose). NEXT_PUBLIC_API_URL is a fallback.
 */

const BASE = process.env.API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";
const VERSION = "v1";

// Cookie namespace so multiple apps on one domain don't collide.
const SLUG = process.env.NEXT_PUBLIC_APP_SLUG ?? "boardy";
export const ACCESS_TOKEN_COOKIE = `${SLUG}_access_token`;
export const REFRESH_TOKEN_COOKIE = `${SLUG}_refresh_token`;
export const SESSION_COOKIE = `${SLUG}_session`;

export type ApiMount = "users" | "core" | "utils";

export const API_CONFIG = {
  BASE_URL: BASE,
  USERS_BASE: `${BASE}/users/api/${VERSION}`,
  CORE_BASE: `${BASE}/core/api/${VERSION}`,
  UTILS_BASE: `${BASE}/utils/api/${VERSION}`,
} as const;

function base(mount: ApiMount): string {
  return mount === "core" ? API_CONFIG.CORE_BASE : mount === "utils" ? API_CONFIG.UTILS_BASE : API_CONFIG.USERS_BASE;
}

/** Build a full endpoint URL for a given mount. */
export function buildUrl(path: string, mount: ApiMount = "users"): string {
  return `${base(mount)}${path}`;
}

const enc = encodeURIComponent;

export const AUTH_URLS = {
  REGISTER: buildUrl("/client/auth/register"),
  LOGIN: buildUrl("/client/auth/login"),
  REFRESH: buildUrl("/client/auth/refresh"),
  LOGOUT: buildUrl("/client/auth/logout"),
  VERIFY_EMAIL: buildUrl("/client/auth/verify-email"),
  RESEND_VERIFICATION: buildUrl("/client/auth/resend-verification"),
  FORGOT_PASSWORD: buildUrl("/client/auth/forgot-password"),
  RESET_PASSWORD: buildUrl("/client/auth/reset-password"),
  OAUTH_AUTHORIZE: (provider: string) => buildUrl(`/client/auth/oauth/${enc(provider)}/authorize-url`),
  OAUTH_CALLBACK: (provider: string) => buildUrl(`/client/auth/oauth/${enc(provider)}/callback`),
} as const;

export const PROFILE_URLS = {
  ME: buildUrl("/client/profile"),
  PASSWORD: buildUrl("/client/profile/password"),
  AVATAR: buildUrl("/client/profile/avatar"),
  AVATAR_COMPLETE: buildUrl("/client/profile/avatar/complete"),
} as const;

export const CORE_URLS = {
  WORKSPACES: {
    LIST: buildUrl("/client/workspaces", "core"),
    DETAIL: (id: string) => buildUrl(`/client/workspaces/${enc(id)}`, "core"),
    MEMBERS: (id: string) => buildUrl(`/client/workspaces/${enc(id)}/members`, "core"),
    MEMBER: (id: string, userId: string) =>
      buildUrl(`/client/workspaces/${enc(id)}/members/${enc(userId)}`, "core"),
    LEAVE: (id: string) => buildUrl(`/client/workspaces/${enc(id)}/leave`, "core"),
    INVITES: (id: string) => buildUrl(`/client/workspaces/${enc(id)}/invites`, "core"),
    INVITE: (id: string, inviteId: string) =>
      buildUrl(`/client/workspaces/${enc(id)}/invites/${enc(inviteId)}`, "core"),
  },
  INVITES: {
    PREVIEW: (token: string) => buildUrl(`/client/invites/${enc(token)}`, "core"),
    ACCEPT: (token: string) => buildUrl(`/client/invites/${enc(token)}/accept`, "core"),
  },
  BOARDS: {
    LIST: buildUrl("/client/boards", "core"),
    DETAIL: (id: string) => buildUrl(`/client/boards/${enc(id)}`, "core"),
    DUPLICATE: (id: string) => buildUrl(`/client/boards/${enc(id)}/duplicate`, "core"),
    FAVORITE: (id: string) => buildUrl(`/client/boards/${enc(id)}/favorite`, "core"),
  },
} as const;

export const UTILS_URLS = {
  CONFIG: buildUrl("/client/config", "utils"),
} as const;

export const API_URLS = {
  AUTH: AUTH_URLS,
  PROFILE: PROFILE_URLS,
  CORE: CORE_URLS,
  UTILS: UTILS_URLS,
} as const;

export default API_URLS;
