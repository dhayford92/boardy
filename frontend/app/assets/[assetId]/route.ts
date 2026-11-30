import { NextResponse } from "next/server";
import { getAccessToken } from "@/lib/actions/auth";
import { buildUrl } from "@/lib/constants/api-urls";

/**
 * GET /assets/{id} → 302 to a short-lived presigned storage URL.
 * <image href> can't send our Bearer token, and the session lives in httpOnly cookies on this
 * origin, so the server resolves the asset (the API checks board access) and redirects.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ assetId: string }> }) {
  const { assetId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(assetId)) return new NextResponse(null, { status: 404 });

  const token = await getAccessToken();
  if (!token) return new NextResponse(null, { status: 401 });

  const res = await fetch(buildUrl(`/client/assets/${assetId}`, "core"), {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!res.ok) return new NextResponse(null, { status: res.status === 404 ? 404 : 502 });

  const { url, expires_in } = (await res.json()) as { url: string; expires_in: number };
  const response = NextResponse.redirect(url, 302);
  // Cache the redirect a little less than the signature lives, per user (private).
  response.headers.set("Cache-Control", `private, max-age=${Math.max(expires_in - 60, 0)}`);
  return response;
}
