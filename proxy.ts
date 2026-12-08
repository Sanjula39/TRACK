import { NextResponse, type NextRequest } from "next/server";
import { hostAllowed, sameOriginWrite } from "@/lib/request-guard";
import { SESSION_COOKIE, appUrl, signInEnabled, verifySessionToken } from "@/lib/session-token";

/**
 * Runs before every route.
 * 1. Unknown Host names are refused (DNS rebinding).
 * 2. Writes from other websites are refused (CSRF), in every mode.
 * 3. Sign-in mode only: everything except the login page and the OAuth routes needs a session.
 *    Pages redirect to /login; API calls get 401.
 */
export function proxy(request: NextRequest) {
  if (!hostAllowed(request.headers.get("host"))) {
    return new NextResponse("This address isn't allowed. Add it to TRACK_ALLOWED_HOSTS in .env.local.", {
      status: 421,
    });
  }
  if (!sameOriginWrite(request.method, request.headers)) {
    return NextResponse.json({ error: "Requests from other websites aren't allowed.", code: "cross-site" }, { status: 403 });
  }

  if (!signInEnabled()) return NextResponse.next();

  const { pathname, search } = request.nextUrl;
  const signedIn = Boolean(verifySessionToken(request.cookies.get(SESSION_COOKIE)?.value));

  if (pathname === "/login") {
    return signedIn ? NextResponse.redirect(appUrl(request, "/")) : NextResponse.next();
  }
  if (pathname.startsWith("/api/auth/") || signedIn) return NextResponse.next();

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Sign in to TRACK first.", code: "signed-out" }, { status: 401 });
  }
  const login = appUrl(request, "/login");
  if (pathname !== "/") login.searchParams.set("next", pathname + search);
  return NextResponse.redirect(login);
}

export const config = {
  // Skip Next.js internals and static files.
  matcher: ["/((?!_next/static|_next/image|icon.svg|favicon.ico|.*\\.(?:png|jpg|svg|ico|webp)$).*)"],
};
