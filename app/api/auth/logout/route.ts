import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, appUrl, signInEnabled, verifySessionToken } from "@/lib/session-token";
import { getUser, updateUser } from "@/lib/user-store";

export const runtime = "nodejs";

/**
 * Signs out of TRACK everywhere: bumping the session version revokes every
 * session for this person, including copied cookies. Saved keys stay, so the
 * next sign-in needs no setup.
 */
export async function POST(request: NextRequest) {
  const claims = signInEnabled() ? verifySessionToken(request.cookies.get(SESSION_COOKIE)?.value) : null;
  const user = claims ? getUser(claims.accountId) : null;
  if (user && (user.sessionVersion ?? 0) === claims!.version) {
    updateUser(user.accountId, (u) => ({ ...u, sessionVersion: (u.sessionVersion ?? 0) + 1 }));
  }
  const response = NextResponse.redirect(appUrl(request, "/login"), 303);
  response.cookies.delete(SESSION_COOKIE);
  return response;
}
