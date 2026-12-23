import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { ADMIN_COOKIE, isValidSessionToken } from "@/lib/admin-auth";

/**
 * Admin auth gate — the one check every /admin page and /api/admin route goes
 * through.
 *
 * It looks the session up in the database (the proxy runs on Node.js, so prisma
 * works here). Having a cookie is not enough: many admin pages load customer
 * data without a check of their own, so a made-up cookie must stop here.
 * If the lookup itself fails it throws, and the request is refused.
 *
 * Allowed without auth:
 *   • /admin/login                           (the login page itself)
 *   • /api/admin/auth/login | /logout         (auth endpoints)
 */
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Don't gate the login page or auth endpoints
  if (
    pathname === "/admin/login" ||
    pathname.startsWith("/api/admin/auth/")
  ) {
    return NextResponse.next();
  }

  const token = request.cookies.get(ADMIN_COOKIE)?.value;
  if (token && await isValidSessionToken(token)) return NextResponse.next();

  // Not logged in, expired, or a made-up cookie — block access
  if (pathname.startsWith("/api/admin/")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Browsing → redirect to login (preserve intended destination via ?next)
  const loginUrl = new URL("/admin/login", request.url);
  loginUrl.searchParams.set("next", pathname + request.nextUrl.search);
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: ["/admin/:path*", "/api/admin/:path*"],
};
