import { cookies } from "next/headers";
import { getAuthHeader } from "./jira";
import { jiraApiBase, refreshTokens } from "./atlassian-oauth";
import type { ConnectionStatus } from "./features";
import { SESSION_COOKIE, signInEnabled, verifySessionToken } from "./session-token";
import { getUser, seal, unseal, updateUser, type StoredUser } from "./user-store";

/**
 * Where each request gets its keys from.
 * - Single-user mode (no Atlassian OAuth app configured): .env.local, as before.
 * - Sign-in mode: only the signed-in person's own keys; nothing falls back to .env.local,
 *   so nobody reads or posts with someone else's account.
 */

export { signInEnabled };

export interface JiraAccess {
  /** Site host for browse links, e.g. your-team.atlassian.net */
  site: string;
  /** REST v3 base without a trailing slash */
  api: string;
  headers: Record<string, string>;
}

export interface AzureConfig {
  org: string;
  pat: string;
  project: string | null;
}

/** The signed-in person, or null (always null in single-user mode). */
export async function currentUser(): Promise<StoredUser | null> {
  if (!signInEnabled()) return null;
  const claims = verifySessionToken((await cookies()).get(SESSION_COOKIE)?.value);
  if (!claims) return null;
  const user = getUser(claims.accountId);
  // A session from before the last sign-out is revoked.
  return user && (user.sessionVersion ?? 0) === claims.version ? user : null;
}

const refreshing = new Map<string, Promise<string | null>>();

/** A valid Atlassian access token, refreshing it (once per user at a time) when close to expiry. */
async function atlassianToken(user: StoredUser): Promise<string | null> {
  if (user.atlassian.expiresAt - Date.now() > 60_000) return unseal(user.atlassian.accessToken);
  const pending = refreshing.get(user.accountId);
  if (pending) return pending;

  const job = (async () => {
    const refresh = user.atlassian.refreshToken ? unseal(user.atlassian.refreshToken) : null;
    if (!refresh) return null;
    try {
      const tokens = await refreshTokens(refresh);
      updateUser(user.accountId, (u) => ({
        ...u,
        atlassian: {
          accessToken: seal(tokens.accessToken),
          refreshToken: tokens.refreshToken ? seal(tokens.refreshToken) : u.atlassian.refreshToken,
          expiresAt: tokens.expiresAt,
        },
      }));
      return tokens.accessToken;
    } catch (err) {
      console.warn("[auth] Atlassian token refresh failed:", err);
      return null;
    }
  })().finally(() => refreshing.delete(user.accountId));
  refreshing.set(user.accountId, job);
  return job;
}

const JSON_HEADERS = { Accept: "application/json", "Content-Type": "application/json" };

export async function getJiraAccess(): Promise<JiraAccess | null> {
  if (!signInEnabled()) {
    const domain = process.env.JIRA_DOMAIN?.replace(/^https?:\/\//, "").replace(/\/$/, "");
    const email = process.env.JIRA_ADMIN_EMAIL;
    const token = process.env.JIRA_ADMIN_API_TOKEN;
    if (!domain || !email || !token) return null;
    return {
      site: domain,
      api: `https://${domain}/rest/api/3`,
      headers: { Authorization: getAuthHeader(email, token), ...JSON_HEADERS },
    };
  }

  const user = await currentUser();
  if (!user) return null;
  const token = await atlassianToken(user);
  if (!token) return null;
  return {
    site: new URL(user.site.url).host,
    api: jiraApiBase(user.site.cloudId),
    headers: { Authorization: `Bearer ${token}`, ...JSON_HEADERS },
  };
}

/** Accepts "my-org", "dev.azure.com/my-org" or the full URL. */
export function normaliseAzureOrg(value: string): string {
  const org = value.trim().replace(/^https?:\/\//, "").replace(/\/$/, "");
  return org.includes("dev.azure.com/") ? (org.split("dev.azure.com/")[1]?.split("/")[0] ?? "") : org;
}

export async function getAzureConfig(): Promise<AzureConfig | null> {
  if (!signInEnabled()) {
    const pat = process.env.AZURE_DEVOPS_PAT?.trim();
    if (!pat) return null;
    return {
      org: normaliseAzureOrg(process.env.AZURE_DEVOPS_ORG ?? ""),
      pat,
      project: process.env.AZURE_DEVOPS_PROJECT?.trim() || null,
    };
  }
  const azure = (await currentUser())?.azure;
  const pat = azure ? unseal(azure.pat) : null;
  return azure && pat ? { org: azure.org, pat, project: azure.project } : null;
}

export async function getTeamsFlowUrl(): Promise<string | null> {
  if (!signInEnabled()) return process.env.TEAMS_FLOW_URL?.trim() || null;
  const teams = (await currentUser())?.teams;
  return teams ? unseal(teams.flowUrl) : null;
}

export async function getCursorApiKey(): Promise<string | null> {
  if (!signInEnabled()) return process.env.CURSOR_API_KEY?.trim() || null;
  const cursor = (await currentUser())?.cursor;
  return cursor ? unseal(cursor.apiKey) : null;
}

export async function connectionStatus(): Promise<ConnectionStatus> {
  const [jira, azure, teams, cursor] = await Promise.all([
    signInEnabled() ? currentUser().then(Boolean) : getJiraAccess().then(Boolean),
    getAzureConfig().then(Boolean),
    getTeamsFlowUrl().then(Boolean),
    getCursorApiKey().then(Boolean),
  ]);
  return { jira, azure, teams, cursor };
}
