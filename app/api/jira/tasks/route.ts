import { NextRequest, NextResponse } from "next/server";
import {
  categorizeTasks,
  computeStats,
  mapIssueToTask,
} from "@/lib/jira";
import {
  jiraSearch,
  resolveJiraUser,
} from "@/lib/jira-resolve";
import type { TasksApiResponse } from "@/lib/types";
import { getJiraAccess } from "@/lib/credentials";

const ISSUE_FIELDS = [
  "summary",
  "status",
  "statusCategory",
  "duedate",
  "priority",
  "issuetype",
  "assignee",
];

export async function GET(request: NextRequest) {
  const searchQuery = request.nextUrl.searchParams.get("assignee")?.trim();

  if (!searchQuery) {
    return NextResponse.json(
      {
        error: "Missing required query parameter: assignee",
        code: "MISSING_ASSIGNEE",
      } satisfies TasksApiResponse,
      { status: 400 },
    );
  }

  console.log("[jira/tasks] Searched Name:", searchQuery);

  const jira = await getJiraAccess();
  if (!jira) {
    return NextResponse.json(
      {
        error:
          "Jira isn't connected. Sign in again, or set the JIRA_* keys in .env.local.",
        code: "CONFIG_ERROR",
      } satisfies TasksApiResponse,
      { status: 500 },
    );
  }

  const { headers } = jira;

  try {
    const user = await resolveJiraUser(jira.api, headers, searchQuery);

    if (!user) {
      console.log("[jira/tasks] Found Account ID: (none)");
      return NextResponse.json(
        {
          error:
            "User not found in Jira. Try their display name, email, or a ticket they own (e.g. PROJ-105).",
          code: "USER_NOT_FOUND",
        } satisfies TasksApiResponse,
        { status: 404 },
      );
    }

    console.log("[jira/tasks] Found Account ID:", user.accountId);

    const jql = `assignee = "${user.accountId}" ORDER BY duedate ASC, updated DESC`;
    const data = await jiraSearch(jira.api,
      headers,
      jql,
      ISSUE_FIELDS,
      100,
    );
    const issues = data.issues ?? [];
    console.log("[jira/tasks] Number of issues returned:", issues.length);

    const tasks = issues.map((issue) => mapIssueToTask(issue, jira.site));
    const categorized = categorizeTasks(tasks);
    const stats = computeStats(categorized);

    return NextResponse.json({
      user,
      tasks: categorized,
      stats,
    } satisfies TasksApiResponse);
  } catch (err) {
    console.error("Unexpected Jira API error:", err);

    if (err instanceof Error && err.message.startsWith("ISSUE_SEARCH_")) {
      return NextResponse.json(
        {
          error: `Failed to fetch tasks from Jira (${err.message.replace("ISSUE_SEARCH_", "")}).`,
          code: "JIRA_ERROR",
        } satisfies TasksApiResponse,
        { status: 502 },
      );
    }

    return NextResponse.json(
      {
        error: "An unexpected error occurred while contacting Jira.",
        code: "JIRA_ERROR",
      } satisfies TasksApiResponse,
      { status: 500 },
    );
  }
}
