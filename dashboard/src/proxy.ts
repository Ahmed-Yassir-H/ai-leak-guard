// Runs before pages render (Next.js 16 renamed "middleware" to "proxy").
// 1. Gives every page a fresh Content Security Policy nonce, so only scripts
//    Next.js itself tagged can run (from the "Per-request CSP nonce" pattern).
// 2. Sends visitors without a session cookie straight to the login page. That
//    is only a shortcut: a cookie can be fake or expired, so every admin page
//    and action checks the session in the database (src/lib/auth/guard.ts).
import { NextResponse, type NextRequest } from "next/server";
import { ADMIN_COOKIE } from "@/lib/auth/cookie-name";
import { buildCsp, newNonce } from "@/lib/csp";

const ADMIN_PATHS = ["/overview", "/policy", "/events", "/connect", "/admins", "/account", "/activity"];

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const adminPath = ADMIN_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  if (adminPath && !request.cookies.has(ADMIN_COOKIE)) {
    return NextResponse.redirect(new URL("/login", request.url));
  }
  const policy = buildCsp(newNonce());
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("Content-Security-Policy", policy); // Next.js reads the nonce from here
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", policy);
  return response;
}

export const config = {
  matcher: ["/((?!api/|_next/static|_next/image|.*\\..*).*)"],
};
