import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { authorizeUrl, redirectUri } from "@/lib/atlassian-oauth";
import { SAFE_NEXT_RE, appUrl, secureCookies, signInEnabled } from "@/lib/session-token";

export const runtime = "nodejs";

const STATE_COOKIE = "track_oauth_state";
const NEXT_COOKIE = "track_oauth_next";

/** Starts "Sign in with Atlassian": remember a one-time state, then go to Atlassian's consent page. */
export async function GET(request: NextRequest) {
  if (!signInEnabled()) return NextResponse.redirect(appUrl(request, "/"));

  const state = randomBytes(24).toString("base64url");
  const response = NextResponse.redirect(authorizeUrl(state, redirectUri(appUrl(request, "/").origin)));
  const cookie = {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: secureCookies(request),
    path: "/api/auth",
    maxAge: 600,
  };
  response.cookies.set(STATE_COOKIE, state, cookie);
  // Where to land after signing in: same-site paths only.
  const next = request.nextUrl.searchParams.get("next") ?? "";
  if (SAFE_NEXT_RE.test(next)) response.cookies.set(NEXT_COOKIE, next, cookie);
  return response;
}
