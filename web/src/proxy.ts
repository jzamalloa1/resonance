import { getSessionCookie } from "better-auth/cookies";
import { type NextRequest, NextResponse } from "next/server";

const PRINT = /^\/reports\/[\w-]+\/print$/;

/**
 * An optimistic gate: a visitor with no session cookie is sent to sign in
 * before any app page renders. Only the cookie's presence is checked here; the
 * pages and every API route verify the session itself (identity.ts).
 */
export function proxy(request: NextRequest) {
  if (getSessionCookie(request)) return NextResponse.next();
  // The report export's browser: the print page checks its pass itself.
  if (PRINT.test(request.nextUrl.pathname) && request.nextUrl.searchParams.has("token")) return NextResponse.next();
  const login = new URL("/login", request.url);
  const next = request.nextUrl.pathname + request.nextUrl.search;
  if (next !== "/") login.searchParams.set("next", next);
  return NextResponse.redirect(login);
}

export const config = {
  // Everything except the sign-in pages, APIs (they answer 401 themselves),
  // Next internals and static files.
  matcher: [
    "/((?!login|signup|api|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|webp|ico|txt|woff2?)$).*)",
  ],
};
