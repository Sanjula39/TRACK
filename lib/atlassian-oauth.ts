/**
 * "Sign in with Atlassian" — OAuth 2.0 (3LO).
 * https://developer.atlassian.com/cloud/jira/platform/oauth-2-3lo-apps/
 */

const AUTH_HOST = "https://auth.atlassian.com";
const API_HOST = "https://api.atlassian.com";

/** Read/post Jira work, look up people, and stay signed in (refresh tokens). */
export const ATLASSIAN_SCOPES = [
  "read:jira-work",
  "write:jira-work",
  "read:jira-user",
  "read:me",
  "offline_access",
];

export interface AtlassianTokens {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: number;
}

export interface AtlassianSite {
  id: string;
  url: string;
  name: string;
  scopes: string[];
}

export interface AtlassianMe {
  account_id: string;
  name: string;
  email?: string;
  picture?: string;
}

function client() {
  const id = process.env.ATLASSIAN_CLIENT_ID?.trim();
  const secret = process.env.ATLASSIAN_CLIENT_SECRET?.trim();
  if (!id || !secret) throw new Error("ATLASSIAN_CLIENT_ID / ATLASSIAN_CLIENT_SECRET are not set.");
  return { id, secret };
}

/** Must match the callback URL registered in the Atlassian developer console exactly. */
export function redirectUri(requestOrigin: string): string {
  const base = process.env.TRACK_BASE_URL?.trim().replace(/\/$/, "") || requestOrigin;
  return `${base}/api/auth/callback`;
}

export function authorizeUrl(state: string, redirect: string): string {
  const url = new URL(`${AUTH_HOST}/authorize`);
  url.searchParams.set("audience", "api.atlassian.com");
  url.searchParams.set("client_id", client().id);
  url.searchParams.set("scope", ATLASSIAN_SCOPES.join(" "));
  url.searchParams.set("redirect_uri", redirect);
  url.searchParams.set("state", state);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("prompt", "consent");
  return url.toString();
}

async function tokenRequest(body: Record<string, string>): Promise<AtlassianTokens> {
  const { id, secret } = client();
  const res = await fetch(`${AUTH_HOST}/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...body, client_id: id, client_secret: secret }),
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`Atlassian token request failed (HTTP ${res.status}): ${await res.text()}`);
  }
  const data = (await res.json()) as { access_token: string; refresh_token?: string; expires_in?: number };
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token ?? null,
    expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000,
  };
}

export function exchangeCode(code: string, redirect: string) {
  return tokenRequest({ grant_type: "authorization_code", code, redirect_uri: redirect });
}

/** Atlassian rotates refresh tokens: always keep the new one. */
export function refreshTokens(refreshToken: string) {
  return tokenRequest({ grant_type: "refresh_token", refresh_token: refreshToken });
}

async function apiGet<T>(path: string, accessToken: string): Promise<T> {
  const res = await fetch(`${API_HOST}${path}`, {
    headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Atlassian ${path} failed (HTTP ${res.status})`);
  return (await res.json()) as T;
}

export const getAccessibleSites = (accessToken: string) =>
  apiGet<AtlassianSite[]>("/oauth/token/accessible-resources", accessToken);

export const getMe = (accessToken: string) => apiGet<AtlassianMe>("/me", accessToken);

/** REST base for one Jira site when calling with an OAuth token. */
export const jiraApiBase = (cloudId: string) => `${API_HOST}/ex/jira/${cloudId}/rest/api/3`;
