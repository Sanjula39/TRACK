import { NextRequest, NextResponse } from "next/server";
import { adfToPlainText } from "@/lib/adf";
import { getJiraAccess } from "@/lib/credentials";
import { ISSUE_KEY_RE } from "@/lib/issue-key";
import type { IssueApiResponse, IssueDetail } from "@/lib/issue-types";

const FIELDS =
  "summary,description,status,assignee,reporter,priority,duedate,issuetype,created,updated,labels,comment";

interface RawIssue {
  key: string;
  fields: {
    summary?: string;
    description?: unknown;
    status?: {
      name?: string;
      statusCategory?: { key?: string; name?: string };
    };
    assignee?: {
      accountId?: string;
      displayName?: string;
      emailAddress?: string;
      avatarUrls?: { "48x48"?: string; "24x24"?: string };
    } | null;
    reporter?: {
      displayName?: string;
      avatarUrls?: { "48x48"?: string; "24x24"?: string };
    } | null;
    priority?: { name?: string } | null;
    duedate?: string | null;
    issuetype?: { name?: string } | null;
    created?: string;
    updated?: string;
    labels?: string[];
    comment?: {
      comments?: Array<{
        author?: { displayName?: string };
        created?: string;
        body?: unknown;
      }>;
    };
  };
}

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

export async function GET(request: NextRequest) {
  const raw = request.nextUrl.searchParams.get("issueKey")?.trim();

  if (!raw) {
    return NextResponse.json(
      {
        error: "Missing required query parameter: issueKey",
        code: "MISSING_KEY",
      } satisfies IssueApiResponse,
      { status: 400 },
    );
  }

  const issueKey = raw.toUpperCase();
  if (!ISSUE_KEY_RE.test(issueKey)) {
    return NextResponse.json(
      {
        error: "Invalid Jira key. Use a format like PROJ-105.",
        code: "INVALID_KEY",
      } satisfies IssueApiResponse,
      { status: 400 },
    );
  }

  const jira = await getJiraAccess();
  if (!jira) {
    return NextResponse.json(
      {
        error: "Jira isn't connected. Sign in again.",
        code: "CONFIG_ERROR",
      } satisfies IssueApiResponse,
      { status: 500 },
    );
  }

  const { headers, api, site: domain } = jira;

  try {
    console.log("[jira/issue] Fetching:", issueKey);
    const url =
      `${api}/issue/${encodeURIComponent(issueKey)}` +
      `?fields=${FIELDS}`;

    const res = await fetch(url, { headers, cache: "no-store" });

    if (res.status === 404) {
      return NextResponse.json(
        {
          error: "Task not found. Please check the Jira Key (e.g., PROJ-123).",
          code: "NOT_FOUND",
        } satisfies IssueApiResponse,
        { status: 404 },
      );
    }

    if (!res.ok) {
      console.error("[jira/issue] Failed:", res.status, await res.text());
      return NextResponse.json(
        {
          error: `Failed to fetch issue (${res.status}).`,
          code: "JIRA_ERROR",
        } satisfies IssueApiResponse,
        { status: 502 },
      );
    }

    const rawIssue = (await res.json()) as RawIssue;

    let recentStatusChanges: IssueDetail["recentStatusChanges"] = [];
    try {
      const clRes = await fetch(
        `${api}/issue/${encodeURIComponent(issueKey)}/changelog?maxResults=40`,
        { headers, cache: "no-store" },
      );
      if (clRes.ok) {
        const cl = (await clRes.json()) as ChangelogResponse;
        for (const entry of cl.values ?? []) {
          for (const item of entry.items ?? []) {
            if (item.field !== "status") continue;
            recentStatusChanges.push({
              from: item.fromString ?? "(none)",
              to: item.toString ?? "(none)",
              when: entry.created ?? "",
              author: entry.author?.displayName ?? "Unknown",
            });
          }
        }
        recentStatusChanges = recentStatusChanges.slice(0, 8);
      }
    } catch (err) {
      console.warn("[jira/issue] Changelog skipped:", err);
    }

    const assignee = rawIssue.fields.assignee;
    const reporter = rawIssue.fields.reporter;
    const comments = [...(rawIssue.fields.comment?.comments ?? [])]
      .reverse()
      .slice(0, 10)
      .map((c) => ({
        author: c.author?.displayName ?? "Unknown",
        created: c.created ?? "",
        body: adfToPlainText(c.body),
      }))
      .filter((c) => c.body.trim().length > 0);

    const issue: IssueDetail = {
      key: rawIssue.key,
      summary: rawIssue.fields.summary ?? "(No summary)",
      description: adfToPlainText(rawIssue.fields.description) || "(No description)",
      status: rawIssue.fields.status?.name ?? "Unknown",
      statusCategory:
        rawIssue.fields.status?.statusCategory?.name ??
        rawIssue.fields.status?.statusCategory?.key ??
        "Unknown",
      issueType: rawIssue.fields.issuetype?.name ?? null,
      priority: rawIssue.fields.priority?.name ?? null,
      dueDate: rawIssue.fields.duedate ?? null,
      created: rawIssue.fields.created ?? null,
      updated: rawIssue.fields.updated ?? null,
      url: `https://${domain}/browse/${rawIssue.key}`,
      assignee: {
        displayName: assignee?.displayName ?? "Unassigned",
        avatarUrl:
          assignee?.avatarUrls?.["48x48"] ??
          assignee?.avatarUrls?.["24x24"] ??
          null,
        accountId: assignee?.accountId ?? null,
        emailAddress: assignee?.emailAddress,
      },
      reporter: reporter
        ? {
            displayName: reporter.displayName ?? "Unknown",
            avatarUrl:
              reporter.avatarUrls?.["48x48"] ??
              reporter.avatarUrls?.["24x24"] ??
              null,
          }
        : null,
      labels: rawIssue.fields.labels ?? [],
      comments,
      recentStatusChanges,
    };

    return NextResponse.json({ issue } satisfies IssueApiResponse);
  } catch (err) {
    console.error("[jira/issue] Unexpected:", err);
    return NextResponse.json(
      {
        error: "An unexpected error occurred while fetching the issue.",
        code: "JIRA_ERROR",
      } satisfies IssueApiResponse,
      { status: 500 },
    );
  }
}
