import { NextResponse } from "next/server";
import { buildAvailabilityFromIssues } from "@/lib/availability";
import type { AvailabilityApiResponse } from "@/lib/availability-types";
import { getJiraAccess } from "@/lib/credentials";
import { jiraSearch } from "@/lib/jira-resolve";

export const runtime = "nodejs";

const FIELDS = ["summary", "status", "duedate", "assignee", "updated"];

export async function GET() {
  const jira = await getJiraAccess();
  if (!jira) {
    return NextResponse.json(
      {
        error: "Jira isn't connected. Sign in again, or set the JIRA_* keys in .env.local.",
        code: "CONFIG_ERROR",
      } satisfies AvailabilityApiResponse,
      { status: 500 },
    );
  }

  // Active (non-Done) work recently touched — used to infer who's free vs loaded
  const jql =
    "assignee is not EMPTY AND statusCategory != Done AND updated >= -21d ORDER BY updated DESC";

  try {
    const data = await jiraSearch(jira.api, jira.headers, jql, FIELDS, 200);
    const issues = data.issues ?? [];
    console.log("[availability] Issues sampled:", issues.length);

    const developers = buildAvailabilityFromIssues(issues, jira.site);
    const counts = {
      available: developers.filter((d) => d.band === "available").length,
      soon: developers.filter((d) => d.band === "soon").length,
      busy: developers.filter((d) => d.band === "busy").length,
      overloaded: developers.filter((d) => d.band === "overloaded").length,
    };

    return NextResponse.json({
      generatedAt: new Date().toISOString(),
      developers,
      counts,
    } satisfies AvailabilityApiResponse);
  } catch (err) {
    console.error("[availability] Error:", err);
    return NextResponse.json(
      {
        error: "Failed to load developer availability from Jira.",
        code: "JIRA_ERROR",
      } satisfies AvailabilityApiResponse,
      { status: 502 },
    );
  }
}
