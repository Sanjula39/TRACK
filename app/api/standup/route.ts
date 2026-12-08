import { NextRequest, NextResponse } from "next/server";
import { adfToPlainText, detectCommentHighlights } from "@/lib/adf";
import {
  synthesizePersonStandup,
  synthesizeStandup,
} from "@/lib/cursor-standup";
import { getAzureActivityForPerson, getDevStatusForIssueKey } from "@/lib/azure-devops";
import { getCursorApiKey, getJiraAccess, type JiraAccess } from "@/lib/credentials";
import {
  ISSUE_KEY_RE,
  jiraSearch,
  resolveJiraUser,
  type JiraSearchIssue,
} from "@/lib/jira-resolve";
import type {
  StandupApiResponse,
  StandupIssueContext,
  StandupPersonContext,
  StandupTicketInfo,
} from "@/lib/standup-types";

export const runtime = "nodejs";

const SINGLE_ISSUE_FIELDS =
  "summary,description,status,assignee,priority,duedate,comment,issuetype";

const PERSON_ISSUE_FIELDS = [
  "summary",
  "status",
  "priority",
  "duedate",
  "issuetype",
  "updated",
  "assignee",
  "comment",
];

interface ChangelogResponse {
  values?: Array<{
    created?: string;
    author?: { displayName?: string };
    items?: Array<{
      field?: string;
      fromString?: string | null;
      toString?: string | null;
    }>;
  }>;
}

function buildTicketInfoFromSearchIssue(
  issue: JiraSearchIssue,
  domain: string,
  fallbackName: string,
  fallbackAvatar: string | null,
): StandupTicketInfo {
  const assignee = issue.fields.assignee;
  return {
    key: issue.key,
    summary: issue.fields.summary ?? "(No summary)",
    status: issue.fields.status?.name ?? "Unknown",
    statusCategory:
      issue.fields.status?.statusCategory?.name ??
      issue.fields.status?.statusCategory?.key ??
      "Unknown",
    issueType: issue.fields.issuetype?.name ?? null,
    priority: issue.fields.priority?.name ?? null,
    dueDate: issue.fields.duedate ?? null,
    assigneeName: assignee?.displayName ?? fallbackName,
    assigneeAvatar:
      assignee?.avatarUrls?.["48x48"] ??
      assignee?.avatarUrls?.["24x24"] ??
      fallbackAvatar,
    url: `https://${domain}/browse/${issue.key}`,
  };
}

function latestCommentText(issue: JiraSearchIssue): string | null {
  const comments = issue.fields.comment?.comments ?? [];
  if (comments.length === 0) return null;
  const last = comments[comments.length - 1];
  const text = adfToPlainText(last.body).trim();
  return text ? text.slice(0, 280) : null;
}

function extractComments(issue: {
  fields: {
    comment?: {
      comments?: Array<{
        author?: { displayName?: string };
        created?: string;
        body?: unknown;
      }>;
    };
  };
}) {
  const comments = issue.fields.comment?.comments ?? [];
  return [...comments]
    .reverse()
    .slice(0, 12)
    .map((c) => {
      const body = adfToPlainText(c.body);
      return {
        author: c.author?.displayName ?? "Unknown",
        created: c.created ?? "",
        body,
        highlights: detectCommentHighlights(body),
      };
    })
    .filter((c) => c.body.trim().length > 0);
}

function extractStatusChanges(changelog: ChangelogResponse) {
  const changes: StandupIssueContext["recentStatusChanges"] = [];
  for (const entry of changelog.values ?? []) {
    for (const item of entry.items ?? []) {
      if (item.field !== "status") continue;
      changes.push({
        from: item.fromString ?? "(none)",
        to: item.toString ?? "(none)",
        when: entry.created ?? "",
        author: entry.author?.displayName ?? "Unknown",
      });
    }
  }
  const prioritized = [
    ...changes.filter((c) => /done|in\s*progress/i.test(`${c.from} ${c.to}`)),
    ...changes.filter(
      (c) => !/done|in\s*progress/i.test(`${c.from} ${c.to}`),
    ),
  ];
  return prioritized.slice(0, 10);
}

function aiErrorMessage(err: unknown): string {
  if (!(err instanceof Error)) {
    return "Failed to generate standup summary. Please try again.";
  }
  if (err.message === "MISSING_CURSOR_KEY") {
    return "The AI standup summary needs a Cursor API key. Add it in Connections.";
  }
  if (err.message.startsWith("CURSOR_FAILED:")) {
    return err.message.replace(/^CURSOR_FAILED:\s*/, "");
  }
  return "Failed to generate standup summary. Please try again.";
}

async function handlePersonStandup(jira: JiraAccess, query: string) {
  const { site: domain, api, headers } = jira;
  const user = await resolveJiraUser(api, headers, query);
  if (!user) {
    return NextResponse.json(
      {
        error:
          "User not found in Jira. Try their display name, email, or a ticket they own (e.g. PROJ-105).",
        code: "USER_NOT_FOUND",
      } satisfies StandupApiResponse,
      { status: 404 },
    );
  }

  console.log("[standup] Person:", user.displayName, user.accountId);

  // Active work + anything touched in the last ~2 days for yesterday/today
  const jql =
    `assignee = "${user.accountId}" AND (statusCategory != Done OR updated >= -2d) ` +
    `ORDER BY updated DESC`;

  const search = await jiraSearch(
    api,
    headers,
    jql,
    PERSON_ISSUE_FIELDS,
    25,
  );
  const issues = search.issues ?? [];
  console.log("[standup] Person tickets:", issues.length);

  if (issues.length === 0) {
    return NextResponse.json(
      {
        error: `No recent or active tickets found for ${user.displayName}.`,
        code: "NOT_FOUND",
      } satisfies StandupApiResponse,
      { status: 404 },
    );
  }

  const tickets = issues.map((issue) => ({
    key: issue.key,
    summary: issue.fields.summary ?? "(No summary)",
    status: issue.fields.status?.name ?? "Unknown",
    statusCategory: issue.fields.status?.statusCategory?.key ?? "undefined",
    priority: issue.fields.priority?.name ?? null,
    updated: issue.fields.updated ?? null,
    dueDate: issue.fields.duedate ?? null,
    url: `https://${domain}/browse/${issue.key}`,
    recentComment: latestCommentText(issue),
  }));

  let azureActivity: string[] = [];
  try {
    const azure = await getAzureActivityForPerson({
      displayName: user.displayName,
      email: user.emailAddress,
      ticketKeys: tickets.map((t) => t.key),
    });
    azureActivity = azure.bullets;
    console.log("[standup] Azure bullets:", azureActivity.length);
  } catch (err) {
    console.warn("[standup] Azure enrichment skipped:", err);
  }

  const personCtx: StandupPersonContext = {
    assigneeName: user.displayName,
    assigneeAvatar: user.avatarUrl,
    accountId: user.accountId,
    tickets,
    yesterdayWindow: "calendar yesterday / last ~24–48h of updates",
    todayWindow: "active (not Done) + today's focus",
    azureActivity,
  };

  const ai = await synthesizePersonStandup(personCtx);

  // Header card: lead with most recently updated ticket, assignee is the person
  const lead = issues[0];
  const ticketInfo = buildTicketInfoFromSearchIssue(
    lead,
    domain,
    user.displayName,
    user.avatarUrl,
  );
  ticketInfo.assigneeName = user.displayName;
  ticketInfo.assigneeAvatar = user.avatarUrl;

  // Ensure ticketSummaries have URLs even if model omitted them
  const urlByKey = new Map(tickets.map((t) => [t.key.toUpperCase(), t.url]));
  const ticketSummaries = ai.ticketSummaries.map((t) => ({
    ...t,
    url: t.url || urlByKey.get(t.key.toUpperCase()) || `https://${domain}/browse/${t.key}`,
  }));

  return NextResponse.json({
    mode: "person",
    ticketInfo,
    tickets: tickets.map(({ recentComment: _c, dueDate: _d, ...rest }) => rest),
    ...ai,
    ticketSummaries,
  } satisfies StandupApiResponse);
}

async function handleTicketStandup(jira: JiraAccess, issueKey: string) {
  const { site: domain, api, headers } = jira;
  const key = issueKey.toUpperCase();
  const issueUrl =
    `${api}/issue/${encodeURIComponent(key)}` +
    `?fields=${SINGLE_ISSUE_FIELDS}&expand=changelog`;

  const issueRes = await fetch(issueUrl, { headers, cache: "no-store" });

  if (issueRes.status === 404) {
    return NextResponse.json(
      {
        error: "Task not found. Please check the Jira Key (e.g., PROJ-123).",
        code: "NOT_FOUND",
      } satisfies StandupApiResponse,
      { status: 404 },
    );
  }

  if (!issueRes.ok) {
    console.error("[standup] Issue fetch failed:", issueRes.status, await issueRes.text());
    return NextResponse.json(
      {
        error: `Failed to fetch Jira issue (${issueRes.status}).`,
        code: "JIRA_ERROR",
      } satisfies StandupApiResponse,
      { status: 502 },
    );
  }

  const issue = (await issueRes.json()) as JiraSearchIssue & {
    changelog?: ChangelogResponse;
  };

  let changelog: ChangelogResponse = issue.changelog ?? { values: [] };
  try {
    const clRes = await fetch(
      `${api}/issue/${encodeURIComponent(key)}/changelog?maxResults=50`,
      { headers, cache: "no-store" },
    );
    if (clRes.ok) changelog = (await clRes.json()) as ChangelogResponse;
  } catch (err) {
    console.warn("[standup] Changelog fetch error:", err);
  }

  const ticketInfo = buildTicketInfoFromSearchIssue(
    issue,
    domain,
    "Unassigned",
    null,
  );
  const comments = extractComments(issue);
  const recentStatusChanges = extractStatusChanges(changelog);
  const description = adfToPlainText(issue.fields.description);

  console.log("[standup] Ticket:", ticketInfo.key, ticketInfo.assigneeName);

  let azureActivity: string[] = [];
  try {
    const azure = await getDevStatusForIssueKey(key);
    azureActivity = azure.pullRequests.map((pr) => {
      const build =
        pr.buildResult && pr.buildResult !== "none"
          ? `, build ${pr.buildResult}`
          : "";
      return `Azure PR !${pr.id} [${pr.status}] — ${pr.title} (${pr.sourceBranch} → ${pr.targetBranch}${build})`;
    });
    console.log("[standup] Ticket Azure PRs:", azureActivity.length);
  } catch (err) {
    console.warn("[standup] Ticket Azure enrichment skipped:", err);
  }

  const context: StandupIssueContext = {
    ticketInfo,
    description,
    comments,
    recentStatusChanges,
    azureActivity,
  };

  const ai = await synthesizeStandup(context);

  return NextResponse.json({
    mode: "ticket",
    ticketInfo,
    tickets: [
      {
        key: ticketInfo.key,
        summary: ticketInfo.summary,
        status: ticketInfo.status,
        statusCategory: ticketInfo.statusCategory,
        priority: ticketInfo.priority,
        updated: null,
        url: ticketInfo.url,
      },
    ],
    ...ai,
  } satisfies StandupApiResponse);
}

export async function GET(request: NextRequest) {
  const q =
    request.nextUrl.searchParams.get("q")?.trim() ||
    request.nextUrl.searchParams.get("assignee")?.trim() ||
    request.nextUrl.searchParams.get("issueKey")?.trim();

  if (!q) {
    return NextResponse.json(
      {
        error: "Missing search query. Pass ?q=<name or PROJ-123>.",
        code: "MISSING_KEY",
      } satisfies StandupApiResponse,
      { status: 400 },
    );
  }

  console.log("[standup] Query:", q);

  const jira = await getJiraAccess();
  if (!jira) {
    return NextResponse.json(
      {
        error: "Jira isn't connected. Sign in again, or set the JIRA_* keys in .env.local.",
        code: "CONFIG_ERROR",
      } satisfies StandupApiResponse,
      { status: 500 },
    );
  }

  if (!(await getCursorApiKey())) {
    return NextResponse.json(
      {
        error: "The AI standup summary needs a Cursor API key. Add it in Connections.",
        code: "CONFIG_ERROR",
      } satisfies StandupApiResponse,
      { status: 500 },
    );
  }

  try {
    // Issue keys → deep single-ticket standup; names/emails → person standup
    if (ISSUE_KEY_RE.test(q)) {
      return await handleTicketStandup(jira, q);
    }
    return await handlePersonStandup(jira, q);
  } catch (err) {
    console.error("[standup] Error:", err);
    if (err instanceof Error && err.message.startsWith("ISSUE_SEARCH_")) {
      return NextResponse.json(
        {
          error: `Failed to fetch tasks from Jira (${err.message.replace("ISSUE_SEARCH_", "")}).`,
          code: "JIRA_ERROR",
        } satisfies StandupApiResponse,
        { status: 502 },
      );
    }
    if (
      err instanceof Error &&
      (err.message === "MISSING_CURSOR_KEY" ||
        err.message.startsWith("CURSOR_FAILED:"))
    ) {
      return NextResponse.json(
        {
          error: aiErrorMessage(err),
          code: "AI_ERROR",
        } satisfies StandupApiResponse,
        { status: 502 },
      );
    }
    return NextResponse.json(
      {
        error: "An unexpected error occurred while building the standup.",
        code: "JIRA_ERROR",
      } satisfies StandupApiResponse,
      { status: 500 },
    );
  }
}
