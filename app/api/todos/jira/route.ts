import { NextResponse } from "next/server";
import { getJiraAccess } from "@/lib/credentials";
import { mapIssueToTask } from "@/lib/jira";
import { jiraSearch } from "@/lib/jira-resolve";

export const runtime = "nodejs";

/** Your open Jira tickets, to add to today's list in one click. */
export async function GET() {
  const jira = await getJiraAccess();
  if (!jira) return NextResponse.json({ error: "Jira isn't connected.", tickets: [] }, { status: 401 });
  try {
    const data = await jiraSearch(
      jira.api,
      jira.headers,
      "assignee = currentUser() AND statusCategory != Done ORDER BY duedate ASC, priority DESC, updated DESC",
      ["summary", "status", "statusCategory", "duedate", "priority", "issuetype"],
      40,
    );
    const tickets = (data.issues ?? []).map((issue) => mapIssueToTask(issue, jira.site));
    return NextResponse.json({ tickets });
  } catch (err) {
    console.error("[todos/jira] Couldn't load tickets:", err);
    return NextResponse.json({ error: "Couldn't load your Jira tickets.", tickets: [] }, { status: 502 });
  }
}
