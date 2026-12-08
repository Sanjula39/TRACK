import type { JiraUser } from "./types";
import { ISSUE_KEY_RE } from "./issue-key";

export { ISSUE_KEY_RE };

export interface JiraAssigneeField {
  accountId?: string;
  displayName?: string;
  emailAddress?: string;
  avatarUrls?: { "48x48"?: string; "24x24"?: string };
}

export interface JiraSearchIssue {
  id: string;
  key: string;
  fields: {
    summary?: string;
    status?: {
      name?: string;
      statusCategory?: { key?: string; name?: string };
    };
    duedate?: string | null;
    priority?: { name?: string } | null;
    issuetype?: { name?: string } | null;
    assignee?: JiraAssigneeField | null;
    updated?: string;
    description?: unknown;
    comment?: {
      comments?: Array<{
        author?: { displayName?: string };
        created?: string;
        body?: unknown;
      }>;
    };
  };
}

export interface JiraSearchResponse {
  issues?: JiraSearchIssue[];
  total?: number;
  errorMessages?: string[];
}

export function escapeJqlString(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

export function assigneeToUser(
  assignee: JiraAssigneeField | null | undefined,
): JiraUser | null {
  if (!assignee?.accountId || !assignee.displayName) return null;
  return {
    accountId: assignee.accountId,
    displayName: assignee.displayName,
    emailAddress: assignee.emailAddress,
    avatarUrl:
      assignee.avatarUrls?.["48x48"] ?? assignee.avatarUrls?.["24x24"] ?? null,
  };
}

export function jiraHeaders(email: string, apiToken: string) {
  const credentials = Buffer.from(`${email}:${apiToken}`).toString("base64");
  return {
    Authorization: `Basic ${credentials}`,
    Accept: "application/json",
    "Content-Type": "application/json",
  };
}

export async function jiraSearch(
  api: string,
  headers: Record<string, string>,
  jql: string,
  fields: string[],
  maxResults = 100,
): Promise<JiraSearchResponse> {
  let res = await fetch(`${api}/search/jql`, {
    method: "POST",
    headers,
    cache: "no-store",
    body: JSON.stringify({ jql, maxResults, fields }),
  });

  if (res.status === 404 || res.status === 410) {
    const searchUrl = new URL(`${api}/search`);
    searchUrl.searchParams.set("jql", jql);
    searchUrl.searchParams.set("maxResults", String(maxResults));
    searchUrl.searchParams.set("fields", fields.join(","));
    res = await fetch(searchUrl.toString(), { headers, cache: "no-store" });
  }

  if (!res.ok) {
    const body = await res.text();
    console.error("Jira search failed:", res.status, body);
    throw new Error(`ISSUE_SEARCH_${res.status}`);
  }

  return (await res.json()) as JiraSearchResponse;
}

async function findUserViaIssueKey(
  api: string,
  headers: Record<string, string>,
  issueKey: string,
): Promise<JiraUser | null> {
  const key = issueKey.toUpperCase();
  const url =
    `${api}/issue/${encodeURIComponent(key)}` +
    `?fields=assignee`;

  const res = await fetch(url, { headers, cache: "no-store" });
  if (res.status === 404) return null;
  if (!res.ok) {
    console.error("Issue assignee lookup failed:", res.status, await res.text());
    return null;
  }

  const data = (await res.json()) as {
    fields?: { assignee?: JiraAssigneeField | null };
  };
  return assigneeToUser(data.fields?.assignee);
}

async function findUserViaPicker(
  api: string,
  headers: Record<string, string>,
  searchQuery: string,
): Promise<JiraUser | null> {
  const url = `${api}/user/picker?query=${encodeURIComponent(searchQuery)}`;
  const res = await fetch(url, { headers, cache: "no-store" });
  if (!res.ok) return null;

  const data = (await res.json()) as {
    users?:
      | Array<{ accountId: string; displayName: string; avatarUrl?: string }>
      | { users?: Array<{ accountId: string; displayName: string; avatarUrl?: string }> };
  };

  const users = Array.isArray(data.users)
    ? data.users
    : (data.users?.users ?? []);
  const matched = users.find((u) => u.accountId);
  if (!matched) return null;

  return {
    accountId: matched.accountId,
    displayName: matched.displayName,
    avatarUrl: matched.avatarUrl ?? null,
  };
}

async function findUserViaSearch(
  api: string,
  headers: Record<string, string>,
  searchQuery: string,
): Promise<JiraUser | null> {
  const url = `${api}/user/search?query=${encodeURIComponent(searchQuery)}`;
  const res = await fetch(url, { headers, cache: "no-store" });
  if (!res.ok) return null;

  const users = (await res.json()) as Array<{
    accountId: string;
    displayName: string;
    emailAddress?: string;
    active?: boolean;
    avatarUrls?: { "48x48"?: string; "24x24"?: string };
  }>;

  const matched = users.find((u) => u.active !== false && u.accountId);
  if (!matched) return null;

  return {
    accountId: matched.accountId,
    displayName: matched.displayName,
    emailAddress: matched.emailAddress,
    avatarUrl:
      matched.avatarUrls?.["48x48"] ?? matched.avatarUrls?.["24x24"] ?? null,
  };
}

async function findUserViaAssigneeJql(
  api: string,
  headers: Record<string, string>,
  searchQuery: string,
): Promise<JiraUser | null> {
  const escaped = escapeJqlString(searchQuery);
  const jql = `assignee = "${escaped}" ORDER BY updated DESC`;

  try {
    const data = await jiraSearch(api, headers, jql, ["assignee"], 5);
    for (const issue of data.issues ?? []) {
      const user = assigneeToUser(issue.fields.assignee);
      if (user) return user;
    }
  } catch (err) {
    console.warn("Assignee JQL resolve failed:", err);
  }

  return null;
}

/** Resolve a teammate by issue key, display name, or email. */
export async function resolveJiraUser(
  api: string,
  headers: Record<string, string>,
  searchQuery: string,
): Promise<JiraUser | null> {
  const q = searchQuery.trim();
  if (!q) return null;

  if (ISSUE_KEY_RE.test(q)) {
    const fromIssue = await findUserViaIssueKey(api, headers, q);
    if (fromIssue) return fromIssue;
  }

  const fromPicker = await findUserViaPicker(api, headers, q);
  if (fromPicker) return fromPicker;

  const fromSearch = await findUserViaSearch(api, headers, q);
  if (fromSearch) return fromSearch;

  return findUserViaAssigneeJql(api, headers, q);
}
