import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Signed session cookie: "<accountId>.<version>.<expiresAtMs>.<hmac>".
 * The version matches the user's stored sessionVersion; signing out bumps it,
 * which revokes every session for that person. proxy.ts checks only the signature
 * (cheap); routes check the version through currentUser().
 */

export const SESSION_COOKIE = "track_session";
export const SESSION_DAYS = 14;

/** Only paths on this site: "/x", not "//evil.com" or "/\evil.com". */
export const SAFE_NEXT_RE = /^\/(?![/\\])[\w\-./?=&%]*$/;

function sign(payload: string): string {
  const secret = process.env.TRACK_SECRET?.trim() ?? "";
  return createHmac("sha256", `session:${secret}`).update(payload).digest("base64url");
}

export function createSessionToken(accountId: string, version: number, now = Date.now()): string {
  const payload = `${Buffer.from(accountId).toString("base64url")}.${version}.${now + SESSION_DAYS * 86_400_000}`;
  return `${payload}.${sign(payload)}`;
}

export interface SessionClaims {
  accountId: string;
  version: number;
}

/** The claims in a correctly signed, unexpired token, else null. */
export function verifySessionToken(token: string | undefined, now = Date.now()): SessionClaims | null {
  if (!token || !process.env.TRACK_SECRET?.trim()) return null;
  const parts = token.split(".");
  if (parts.length !== 4) return null;
  const [id, version, expires, mac] = parts;
  const expected = Buffer.from(sign(`${id}.${version}.${expires}`));
  const given = Buffer.from(mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  if (!(Number(expires) > now) || !/^\d+$/.test(version)) return null;
  const accountId = Buffer.from(id, "base64url").toString("utf8");
  return accountId ? { accountId, version: Number(version) } : null;
}

/** The address TRACK is served on, when TRACK_BASE_URL is set. */
function baseUrl(): URL | null {
  const base = process.env.TRACK_BASE_URL?.trim();
  if (!base) return null;
  try {
    return new URL(base);
  } catch {
    return null;
  }
}

/**
 * An absolute URL on the address the person actually opened: TRACK_BASE_URL, else the Host header
 * (already checked by proxy.ts). Forwarded-host headers are ignored because any client can set them.
 * request.url can say "localhost" when the browser used 127.0.0.1, and cookies don't cross those.
 */
export function appUrl(request: { headers: Headers; nextUrl: URL }, path: string): URL {
  const base = baseUrl();
  if (base) return new URL(path, base);
  const host = request.headers.get("host") ?? request.nextUrl.host;
  return new URL(path, `${request.nextUrl.protocol}//${host}/`);
}

/** Cookies get the Secure flag whenever TRACK is served over HTTPS. */
export function secureCookies(request: { nextUrl: URL }): boolean {
  return (baseUrl()?.protocol ?? request.nextUrl.protocol) === "https:";
}

/**
 * Sign-in mode is on once an Atlassian OAuth app and TRACK_SECRET (32+ characters,
 * used to sign sessions and encrypt saved keys) are configured.
 */
export function signInEnabled(): boolean {
  return Boolean(
    process.env.ATLASSIAN_CLIENT_ID?.trim() &&
      process.env.ATLASSIAN_CLIENT_SECRET?.trim() &&
      (process.env.TRACK_SECRET?.trim().length ?? 0) >= 32,
  );
}
