import { NextResponse, type NextRequest } from "next/server";
import { jwtDecode } from "jwt-decode";
import {
  ACCESS_TOKEN_COOKIE,
  API_URLS,
  REFRESH_TOKEN_COOKIE,
  SESSION_COOKIE,
} from "@/lib/constants/api-urls";

/**
 * Route protection (Next 16 `proxy.ts`, formerly middleware). The ONLY auth gate: layouts and
 * pages never read cookies (with cacheComponents that would be a build error outside Suspense).
 *
 * - Public: auth pages (/login, /register, ...), /oauth/callback/*, static assets.
 * - Everything else requires a session. An expired access token is refreshed here, and the new
 *   cookie is written on the response AND forwarded on the request so this render already sees it.
 * - Signed-in users are bounced off /login and /register.
 */
const PUBLIC_PATHS = ["/login", "/register", "/forgot-password", "/reset-password", "/verify-email", "/oauth/callback"];
const GUEST_ONLY = ["/login", "/register"];

const COOKIE_OPTS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
};

function isFresh(token: string | undefined): boolean {
  if (!token) return false;
  try {
    return jwtDecode<{ exp: number }>(token).exp > Math.floor(Date.now() / 1000) + 5;
  } catch {
    return false;
  }
}

async function refresh(refreshToken: string): Promise<{ access_token: string; expires_in: number } | null> {
  try {
    const res = await fetch(API_URLS.AUTH.REFRESH, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: refreshToken }),
    });
    return res.ok ? await res.json() : null;
  } catch {
    return null; // API unreachable: treat as signed out for this request
  }
}

const matches = (pathname: string, list: string[]) =>
  list.some((p) => pathname === p || pathname.startsWith(`${p}/`));

export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const access = request.cookies.get(ACCESS_TOKEN_COOKIE)?.value;
  const refreshToken = request.cookies.get(REFRESH_TOKEN_COOKIE)?.value;
  const signedIn = isFresh(access) || Boolean(refreshToken);

  if (matches(pathname, GUEST_ONLY) && signedIn) {
    return NextResponse.redirect(new URL("/", request.url));
  }
  if (matches(pathname, PUBLIC_PATHS)) return NextResponse.next();

  if (isFresh(access)) return NextResponse.next();

  if (refreshToken) {
    const tokens = await refresh(refreshToken);
    if (tokens) {
      request.cookies.set(ACCESS_TOKEN_COOKIE, tokens.access_token); // visible to this render
      const response = NextResponse.next({ request: { headers: request.headers } });
      response.cookies.set(ACCESS_TOKEN_COOKIE, tokens.access_token, { ...COOKIE_OPTS, maxAge: tokens.expires_in });
      return response;
    }
  }

  const login = new URL("/login", request.url);
  if (pathname !== "/") login.searchParams.set("next", `${pathname}${search}`);
  const response = NextResponse.redirect(login);
  for (const name of [ACCESS_TOKEN_COOKIE, REFRESH_TOKEN_COOKIE, SESSION_COOKIE]) response.cookies.delete(name);
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
